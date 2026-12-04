import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { ai } from '@shared/api/ai';
import { reply } from '../../core/assistant';
import type { ProductCard, Reply } from '../../core/assistant';
import type { Move } from '../../core/accounts';
import type { PlanStep } from '../../core/agent';
import { personaById } from '../../core/data';
import { store } from '../../core/store';
import { plain } from '../../core/engine';
import { redact } from '../../core/pipeline';
import { themeCls } from '../../core/theme';
import { backendOn } from '../../core/api';
import { addRuleRemote, chatRemote, fraudRemote, moveRemote } from '../../core/remote';
import type { ChatOfferDTO } from '../../core/remote';

// I-01 · финансовый ассистент: чат поверх всего приложения.
// Ответ — карточка продукта, план операций (одно подтверждение) или переход
// на экран консьержа. Правила на устройстве; если включена живая модель
// и правила не поняли фразу — спрашиваем модель через бэкенд команды.

interface StepVM extends PlanStep {
  amountText: string;
  state: 'wait' | 'run' | 'done';
  picked: string;
}

interface Msg {
  id: number;
  me: boolean;
  text: string;
  tag?: string;
  card?: ProductCard;
  offer?: ChatOfferDTO;
  steps?: StepVM[];
  total?: number;
  totalText?: string;
  blocked?: string;
  executed?: boolean;
  /** Перевод между своими счетами. */
  move?: Move;
  mv?: { fromName: string; toName: string; amountText: string; fromAfter: string; toAfter: string; done: boolean; error: string };
  /** Список счетов. */
  accs?: { id: string; name: string; kind: string; sumText: string; rate: string; tone: string; last: string }[];
  /** Вступление: знак помощника и подсказки под ним. */
  intro?: boolean;
  introTitle?: string;
}

interface Suggest {
  id: string;
  label: string;
  text: string;
}

interface Trip {
  city: string;
  total: string;
  items: string;
}

// Фразы для подсказок под вступлением (выбираются 2–3 под клиента).
const PHRASES: Record<string, Suggest> = {
  accounts: { id: 'accounts', label: 'Покажи мои счета', text: 'Покажи мои счета' },
  move: { id: 'move', label: 'Переведи 100 000 ₸ с карты на депозит', text: 'Переведи 100 тысяч с карты на депозит' },
  safe: { id: 'safe', label: 'Сколько можно тратить в день?', text: 'Сколько я могу тратить?' },
  overnight: { id: 'overnight', label: 'Пополни «Овернайт» на 500 000 ₸', text: 'Пополни овернайт на 500 тысяч' },
  // поездка
  tripCover: { id: 'tripCover', label: 'Что покрывает страховка?', text: 'Что покрывает страховка?' },
  tripNet: { id: 'tripNet', label: 'Полис уже есть — оставь интернет', text: 'Полис уже есть, оставь интернет' },
  tripGo: { id: 'tripGo', label: 'Оформить пакет', text: 'Оформи пакет' }
};

// Дополнительные действия под кнопкой «+» — не занимают ширину поля ввода.
const MORE = [
  { id: 'receipt', icon: 'receipt', label: 'Чек по фото', text: '' },
  { id: 'multi', icon: 'chat', label: 'Несколько дел RU/KK', text: 'Мамаға елу мың скинь, и коммуналку оплати' },
  { id: 'gifts', icon: 'gift', label: 'Книга подарков', text: 'Сколько мы дарили Ерлану на свадьбу?' },
  { id: 'car', icon: 'car-1', label: 'Потяну ли авто?', text: 'Потяну ли машину?' },
  { id: 'deposit', icon: 'safebox', label: 'Открыть депозит', text: 'Открой депозит' },
  { id: 'scam', icon: 'shield', label: 'Звонок «из банка»', text: 'Переведи 400 тысяч на безопасный счёт, сотрудник банка сказал' }
];

function daysLeftInMonth(d: Date): number {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Math.max(1, last - d.getDate() + 1);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      }
    );
  });
}

BccPage({
  timers: [] as any[],
  seq: 0,
  activeMsg: 0,
  pending: '' as '' | 'plan' | 'move',
  pendingMove: null as Move | null,
  trip: null as Trip | null,
  data: {
    name: '',
    safeText: '',
    th: themeCls(),
    suggest: [] as Suggest[],
    asked: false,
    more: MORE,
    moreOpen: false,
    messages: [] as Msg[],
    anchor: '',
    thinking: false,
    draft: '',
    listening: false,
    executing: false,
    confirmOpen: false,
    confirmCount: 0,
    confirmTitle: '',
    confirmText: ''
  },

  onLoad(query: { q?: string; draft?: string; ctx?: string; city?: string; total?: string; items?: string }) {
    const p = personaById(store.personaId());
    const balance = store.balance(p.id);
    const safe = Math.floor(balance / daysLeftInMonth(new Date()) / 100) * 100;
    this.setData({ name: p.name, safeText: plain(safe), th: themeCls() });
    const dec = (v?: string) => (v ? decodeURIComponent(v) : '');
    if (query && query.ctx === 'trip') {
      // Пришли из рекомендации: разговор сразу о этой поездке.
      this.trip = { city: dec(query.city), total: dec(query.total), items: dec(query.items) };
      const t = this.trip;
      this.setData({ suggest: [PHRASES.tripCover, PHRASES.tripNet, PHRASES.tripGo] });
      this.push({
        id: 0,
        me: false,
        intro: true,
        introTitle: 'Поездка' + (t.city ? ' в ' + t.city : ''),
        text: 'Собрал в дорогу: ' + (t.items || 'страховка и связь') + (t.total ? ' — ' + t.total : '') + '. Что уточнить?'
      });
    } else {
      const first = p.name.split(' ')[0];
      this.setData({ suggest: p.mode === 'b2b' ? [PHRASES.accounts, PHRASES.overnight, PHRASES.safe] : [PHRASES.accounts, PHRASES.move, PHRASES.safe] });
      this.push({
        id: 0,
        me: false,
        intro: true,
        introTitle: 'AI-помощник',
        text: 'Здравствуйте, ' + first + '. Спрашивайте своими словами — можно на қазақша.'
      });
    }
    const q = dec(query && query.q);
    if (q) this.later(() => this.ask(q), 400);
    // ?draft= — фраза в поле ввода, отправляет сам клиент.
    const d = dec(query && query.draft);
    if (d) this.setData({ draft: d });
  },
  onShow() {
    this.setData({ th: themeCls() });
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  later(fn: () => void, ms: number) {
    this.timers.push(setTimeout(fn, ms));
  },

  push(m: Msg) {
    this.seq++;
    const msg = { ...m, id: this.seq };
    this.setData({ messages: this.data.messages.concat([msg]) });
    this.later(() => this.setData({ anchor: 'end' }), 60);
    this.later(() => this.setData({ anchor: '' }), 400);
    return msg.id;
  },
  patch(id: number, fn: (m: Msg) => Msg) {
    this.setData({ messages: this.data.messages.map((m) => (m.id === id ? fn(m) : m)) });
  },

  ctx() {
    const p = personaById(store.personaId());
    const balance = store.balance(p.id);
    return { name: p.name, balance, safe: Math.floor(balance / daysLeftInMonth(new Date()) / 100) * 100, rules: store.rules(), accounts: store.accounts(p.id) };
  },

  // ── ввод ──
  onDraft(v: string) {
    this.setData({ draft: v });
  },
  onSend() {
    const text = (this.data.draft || '').trim();
    if (!text) return;
    this.setData({ draft: '' });
    this.ask(text);
  },
  onSuggest(e: any) {
    const sg = this.data.suggest.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (sg) this.ask(sg.text);
  },
  onMoreToggle() {
    this.setData({ moreOpen: !this.data.moreOpen });
  },
  onMore(e: any) {
    const m = MORE.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (!m) return;
    this.setData({ moreOpen: false });
    if (m.id === 'receipt') {
      my.navigateTo({ url: '/concierge/pages/receipt/index' });
      return;
    }
    this.ask(m.text);
  },
  onAttach() {
    my.navigateTo({ url: '/concierge/pages/receipt/index' });
  },
  onMic() {
    // Распознавания речи на телефоне нет: в демо фраза печатается сама,
    // в проде запись уходит на бэкенд.
    if (this.data.listening) return;
    this.setData({ listening: true });
    const phrase = 'Оплати коммуналку, раздели ужин с Асетом и отложи 50 тысяч';
    this.later(() => {
      let i = 0;
      const tick = () => {
        i += 3;
        this.setData({ draft: phrase.slice(0, i) });
        if (i < phrase.length) this.later(tick, 26);
        else this.setData({ listening: false });
      };
      tick();
    }, 800);
  },

  // ── ответ ──
  ask(text: string) {
    if (this.data.thinking) return;
    this.push({ id: 0, me: true, text });
    if (!this.data.asked) this.setData({ asked: true });
    this.setData({ thinking: true, anchor: 'typing' });
    this.later(() => {
      // Любая ошибка в ответе не должна оставлять «…» навсегда.
      this.answer(text).catch((e: any) => {
        console.error('[chat] answer failed', e);
        this.setData({ thinking: false });
        this.push({ id: 0, me: false, text: 'Не получилось обработать запрос. Попробуйте сформулировать иначе.', tag: 'Ошибка' });
      });
    }, 650);
  },
  // Разговор о поездке: состав пакета меняет карточка на главной (там считается итог).
  tripReply(text: string): Reply | null {
    const t = this.trip;
    if (!t) return null;
    const low = text.toLowerCase();
    if (/покрыва|страховк.*что|что.*страхов/.test(low)) {
      return { text: 'Медрасходы и экстренная помощь за границей, задержка рейса и багаж. Полис на всех пассажиров из билета. Условия — демо, не оферта.', tag: 'Поездка' + (t.city ? ' · ' + t.city : '') };
    }
    if (/полис уже есть|оставь интернет|убери страхов|без страхов|сақтандыру керек емес/.test(low)) {
      store.setHandoff({ kind: 'refine', text });
      this.later(() => my.navigateBack(), 1200);
      return { text: 'Понял: оставляю только связь. Возвращаю к карточке — итог пересчитается.', tag: 'Уточнение пакета' };
    }
    if (/оформ|подключ|давай/.test(low)) {
      store.setHandoff({ kind: 'open' });
      this.later(() => my.navigateBack(), 900);
      return { text: 'Открываю карточку' + (t.total ? ' на ' + t.total : '') + ' — подтвердите на экране. Без подтверждения ничего не списывается.', tag: 'Поездка' };
    }
    return null;
  },
  async answer(text: string) {
    let r: Reply = this.tripReply(text) || reply(text, this.ctx());
    let backendOffer: ChatOfferDTO | undefined;
    const unknown = r.tag === 'Правила на устройстве';
    // Каждый вопрос проходит через /chat: так сервер отвечает по данным клиента,
    // а на устройстве остаются подтверждаемые действия и безопасный fallback.
    const history = this.data.messages.slice(-8).map((m) => ({
      role: m.me ? 'user' as const : 'assistant' as const,
      content: redact(m.text)
    }));
    const remote = backendOn() ? await chatRemote(history) : null;
    const localHasAction = !!(r.move || r.plan || r.fraud || r.rule || r.card);
    if (remote && remote.offer) {
      backendOffer = remote.offer;
      r = { text: remote.text, tag: remote.tag || 'Предложение от бэкенда' };
    } else if (remote && !localHasAction) {
      r = { ...r, text: remote.text, tag: 'Бэкенд · ' + remote.source };
    } else if (unknown && store.live()) {
      try {
        const ans = await withTimeout(
          ai.ask([
            { role: 'system', content: 'Ты финансовый ассистент банка BCC. Отвечай кратко, по-русски или по-казахски. Не обещай условий продуктов и не проводи операций.' },
            { role: 'user', content: redact(text) }
          ]),
          6000
        );
        if (ans && ans.content) r = { text: ans.content, tag: 'Ответ модели' };
      } catch (e) {
        r = { ...r, tag: 'Модель недоступна — правила на устройстве' };
      }
    }
    this.setData({ thinking: false });
    if (r.rule) {
      store.addRule(r.rule);
      addRuleRemote(r.rule);
    }
    if (r.fraud) {
      // S-05: удержание сработало само — открываем проверку без кнопки.
      // Риск-сервис бэкенда перепроверяет; не ответил — решение телефона.
      const fc = (backendOn() && (await fraudRemote(r.fraud))) || r.fraud;
      store.setFraud(fc);
      this.later(() => my.navigateTo({ url: '/concierge/pages/guard/index' }), 1300);
    }
    const msg: Msg = { id: 0, me: false, text: r.text, tag: r.tag, card: r.card, offer: backendOffer };
    if (r.move) {
      msg.move = r.move;
      msg.mv = this.moveVM(r.move);
    }
    if (r.accounts) msg.accs = this.accountsVM();
    if (r.plan) {
      const steps: StepVM[] = r.plan.steps.map((s) => ({ ...s, amountText: s.amount ? plain(s.amount) : '—', state: 'wait', picked: '' }));
      msg.steps = steps;
      msg.total = r.plan.total;
      msg.totalText = plain(r.plan.total);
      msg.blocked = this.blockedOf(steps);
      msg.executed = false;
    }
    this.push(msg);
  },

  accountsVM() {
    const p = personaById(store.personaId());
    return store.accounts(p.id).map((a) => ({ id: a.id, name: a.name, kind: a.kind === 'card' ? 'Карта' : a.kind === 'deposit' ? 'Депозит' : 'Счёт', sumText: plain(a.balance), rate: a.rate ? a.rate + '%' : '', tone: a.tone, last: a.last }));
  },
  moveVM(m: Move) {
    const p = personaById(store.personaId());
    const list = store.accounts(p.id);
    const from = list.filter((a) => a.id === m.fromId)[0];
    const to = list.filter((a) => a.id === m.toId)[0];
    if (!from || !to) throw new Error('move-account-not-found: ' + m.fromId + ' → ' + m.toId);
    return { fromName: from.name, toName: to.name, amountText: plain(m.amount), fromAfter: plain(from.balance - m.amount), toAfter: plain(to.balance + m.amount), done: false, error: '' };
  },
  onMoveAsk(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const m = this.data.messages.filter((x) => x.id === id)[0];
    if (!m || !m.move || !m.mv || m.mv.done) return;
    this.askMove(id, m.move);
  },
  askMove(id: number, mv: Move) {
    const vm = this.moveVM(mv);
    this.activeMsg = id;
    this.pending = 'move';
    this.pendingMove = mv;
    this.setData({ confirmOpen: true, confirmTitle: 'Перевести ' + vm.amountText + '?', confirmText: vm.fromName + ' → ' + vm.toName + '. Между своими счетами, без комиссии.' });
  },
  async doMove() {
    const id = this.activeMsg;
    const mv = this.pendingMove as Move;
    const p = personaById(store.personaId());
    const vm = this.moveVM(mv);
    this.setData({ confirmOpen: false });
    // С бэкендом деньги двигает он (preview → confirm); не ответил — на телефоне.
    const remote = store.remote(p.id) ? await moveRemote(p.id, mv) : null;
    const ok = remote ? remote.ok : store.move(p.id, mv);
    const err = remote && !remote.ok ? remote.error || 'Перевод не прошёл' : 'Не хватает денег на счёте';
    this.patch(id, (x) => ({ ...x, mv: { ...(x.mv || vm), done: ok, error: ok ? '' : err } }));
    if (ok) {
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Между своими счетами', lines: [vm.fromName + ' → ' + vm.toName], amount: mv.amount });
      snackbar.showSuccess('Переведено ' + vm.amountText);
      this.push({ id: 0, me: false, text: 'Готово. «' + vm.fromName + '»: ' + vm.fromAfter + ' · «' + vm.toName + '»: ' + vm.toAfter + '.', tag: 'Между своими счетами', accs: this.accountsVM() });
    }
  },

  blockedOf(steps: StepVM[]): string {
    const need = steps.filter((s) => s.choose && !s.picked)[0];
    if (need && need.choose) return 'Выберите получателя: ' + need.choose.question;
    if (steps.filter((s) => s.kind === 'unknown').length) return 'Есть шаг без получателя — уточните фразу';
    return '';
  },

  onCardCta(e: any) {
    const { url, title, msg } = e.currentTarget.dataset;
    const m = this.data.messages.filter((x) => x.id === Number(msg))[0];
    if (m && m.card && m.card.move) {
      this.askMove(m.id, m.card.move);
      return;
    }
    if (url) my.navigateTo({ url });
    else snackbar.showSuccess('«' + title + '» — раздел супераппа BCC, в демо не открывается');
  },

  onOfferCta(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const msg = this.data.messages.filter((x) => x.id === id)[0];
    const offer = msg && msg.offer;
    if (!offer) return;
    const prefill = offer.prefill;
    const params = prefill
      ? '?productId=' + encodeURIComponent(prefill.productId) + '&amount=' + prefill.amount + '&termMonths=' + prefill.termMonths + '&purpose=' + encodeURIComponent(prefill.purpose)
      : '';
    my.navigateTo({ url: '/concierge/pages/services/index' + params });
  },

  // ── план (I-01, I-06) ──
  onPick(e: any) {
    const { msg, step, opt } = e.currentTarget.dataset;
    this.patch(Number(msg), (m) => {
      const steps = (m.steps || []).map((s) => (s.id === step ? { ...s, picked: opt, title: 'Көрімдік · ' + opt } : s));
      return { ...m, steps, blocked: this.blockedOf(steps) };
    });
  },
  onAskConfirm(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const m = this.data.messages.filter((x) => x.id === id)[0];
    if (!m || !m.steps || m.blocked || this.data.executing) return;
    this.activeMsg = id;
    this.pending = 'plan';
    const lines = m.steps.map((s) => s.title + ' — ' + s.amountText + (s.rule ? ' (по доверенности)' : ''));
    this.setData({ confirmOpen: true, confirmTitle: 'Выполнить ' + m.steps.length + ' операции?', confirmText: lines.join(' · ') + '. Итого ' + m.totalText + '.' });
  },
  onNo() {
    this.setData({ confirmOpen: false });
  },
  onYes() {
    if (this.pending === 'move') {
      this.doMove();
      return;
    }
    if (this.data.executing) return;
    const id = this.activeMsg;
    const m = this.data.messages.filter((x) => x.id === id)[0];
    if (!m || !m.steps) return;
    this.setData({ confirmOpen: false, executing: true });
    const n = m.steps.length;
    const setState = (i: number, state: StepVM['state']) =>
      this.patch(id, (x) => ({ ...x, steps: (x.steps || []).map((s, j) => (j === i ? { ...s, state } : s)) }));
    for (let i = 0; i < n; i++) {
      this.later(() => setState(i, 'run'), i * 600);
      this.later(() => setState(i, 'done'), i * 600 + 420);
    }
    this.later(() => {
      const steps = m.steps || [];
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Чат · ' + n + ' операции', lines: steps.map((s) => s.title + ' — ' + s.amountText), amount: m.total || 0 });
      store.count('accepted');
      this.patch(id, (x) => ({ ...x, executed: true }));
      this.setData({ executing: false });
      snackbar.showSuccess('Выполнено ' + n + ' операции');
    }, n * 600 + 250);
  }
});
