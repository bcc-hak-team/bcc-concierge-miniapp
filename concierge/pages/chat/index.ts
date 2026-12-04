import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { ai } from '@shared/api/ai';
import { device, isCancelled } from '@shared/api/device';
import { reply } from '../../core/assistant';
import type { ProductCard, Reply } from '../../core/assistant';
import type { Move } from '../../core/accounts';
import type { PlanStep } from '../../core/agent';
import { personaById } from '../../core/data';
import { store } from '../../core/store';
import { plain } from '../../core/engine';
import { redact } from '../../core/pipeline';
import { themeCls } from '../../core/theme';
import { estimatedMonthlyCashback, profileFromOperations, plainCount } from '../../core/analytics';
import { parseStatementCsv } from '../../core/statement';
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

interface ChatTool {
  id: string;
  category: string;
  icon: string;
  label: string;
  action: 'ask' | 'route' | 'statement' | 'recap' | 'insight';
  value?: string;
}

const TOOL_CATEGORIES = [
  { id: 'all', label: 'Все' },
  { id: 'operations', label: 'Операции' },
  { id: 'security', label: 'Безопасность' },
  { id: 'travel', label: 'Поездки' },
  { id: 'money', label: 'Деньги' },
  { id: 'family', label: 'Семья' },
  { id: 'business', label: 'Бизнес' },
  { id: 'analytics', label: 'AI и аналитика' },
  { id: 'settings', label: 'Настройки' }
];

const TOOL_CATALOG: ChatTool[] = [
  { id: 'statement', category: 'operations', icon: 'card', label: 'Загрузить выписку', action: 'statement' },
  { id: 'receipt', category: 'operations', icon: 'receipt', label: 'Разобрать чек', action: 'route', value: '/concierge/pages/receipt/index' },
  { id: 'multi', category: 'operations', icon: 'chat', label: 'Несколько операций', action: 'ask', value: 'Мамаға елу мың скинь, и коммуналку оплати' },
  { id: 'accounts', category: 'operations', icon: 'card', label: 'Мои счета и карты', action: 'ask', value: 'Покажи мои счета' },
  { id: 'transfer', category: 'operations', icon: 'repeat', label: 'Перевод между счетами', action: 'ask', value: 'Переведи 100 тысяч с карты на депозит' },
  { id: 'utility', category: 'operations', icon: 'communal', label: 'Оплатить коммуналку', action: 'ask', value: 'Оплати коммуналку 24 тысячи' },
  { id: 'safe', category: 'operations', icon: 'safebox', label: 'Сколько можно тратить?', action: 'ask', value: 'Сколько я могу тратить?' },
  { id: 'simulate', category: 'operations', icon: 'cashadd', label: 'Новая операция', action: 'route', value: '/concierge/pages/home/index' },
  { id: 'moment', category: 'operations', icon: 'chat', label: 'AI-момент и пакет действий', action: 'route', value: '/concierge/pages/home/index' },
  { id: 'why', category: 'analytics', icon: 'chartgraph', label: 'Почему я это вижу', action: 'route', value: '/concierge/pages/xray/index' },

  { id: 'fraud', category: 'security', icon: 'shield', label: 'Проверить антифрод', action: 'ask', value: 'Переведи 400 тысяч на безопасный счёт, сотрудник банка сказал' },
  { id: 'family-fraud', category: 'security', icon: 'shield', label: 'Защитить перевод близким', action: 'route', value: '/concierge/pages/family/index' },
  { id: 'pushes', category: 'security', icon: 'history', label: 'Мои уведомления', action: 'route', value: '/concierge/pages/inbox/index' },

  { id: 'trip', category: 'travel', icon: 'airplaneup', label: 'Подготовиться к поездке', action: 'ask', value: 'Купил билеты Air Astana в Стамбул' },
  { id: 'insurance', category: 'travel', icon: 'shield', label: 'Страховка и eSIM', action: 'ask', value: 'Подбери пакет к поездке в Стамбул' },
  { id: 'trip-facts', category: 'travel', icon: 'chartgraph', label: 'Почему AI заметил поездку', action: 'route', value: '/concierge/pages/xray/index' },

  { id: 'deposit', category: 'money', icon: 'safebox', label: 'Открыть или пополнить депозит', action: 'ask', value: 'Открой депозит' },
  { id: 'goals', category: 'money', icon: 'gift', label: 'Цели и накопления', action: 'route', value: '/concierge/pages/money/index' },
  { id: 'auto-pay', category: 'money', icon: 'repeat', label: 'Автоплатежи', action: 'route', value: '/concierge/pages/money/index?tab=habits' },
  { id: 'subscriptions', category: 'money', icon: 'card', label: 'Подписки и возвраты', action: 'route', value: '/concierge/pages/money/index?tab=subs' },
  { id: 'credit', category: 'money', icon: 'calculator', label: 'Кредит наличными', action: 'ask', value: 'Рассчитай кредит наличными' },
  { id: 'mortgage', category: 'money', icon: 'home', label: 'Ипотека', action: 'ask', value: 'Рассчитай ипотеку' },
  { id: 'car', category: 'money', icon: 'car-1', label: 'Потяну ли авто?', action: 'route', value: '/concierge/pages/afford/index' },
  { id: 'fx', category: 'money', icon: 'chartgraph', label: 'Курс и обмен', action: 'route', value: '/concierge/pages/money/index' },
  { id: 'invest', category: 'money', icon: 'chartgraph', label: 'Инвестиции', action: 'ask', value: 'Как начать инвестировать после подушки?' },
  { id: 'cashback', category: 'money', icon: 'cashadd', label: 'Кешбэк по моим тратам', action: 'insight', value: 'cashback' },

  { id: 'family', category: 'family', icon: 'chat', label: 'Семья и родители', action: 'route', value: '/concierge/pages/family/index' },
  { id: 'family-rule', category: 'family', icon: 'repeat', label: 'Поручить регулярный платёж', action: 'ask', value: 'Коммуналку плати сам до 30 тысяч' },
  { id: 'gifts', category: 'family', icon: 'gift', label: 'Книга подарков', action: 'ask', value: 'Сколько мы дарили Ерлану на свадьбу?' },
  { id: 'toy', category: 'family', icon: 'gift', label: 'Той-касса и сборы', action: 'route', value: '/concierge/pages/toy/index' },
  { id: 'split-bill', category: 'family', icon: 'receipt', label: 'Разделить счёт по чеку', action: 'route', value: '/concierge/pages/receipt/index' },

  { id: 'cfo', category: 'business', icon: 'shop', label: 'AI-CFO и агент продавца', action: 'route', value: '/concierge/pages/business/index' },
  { id: 'cash-gap', category: 'business', icon: 'chartgraph', label: 'Кассовый разрыв', action: 'ask', value: 'Покажи прогноз кассового разрыва' },
  { id: 'surplus', category: 'business', icon: 'safebox', label: 'Свободный остаток / овернайт', action: 'route', value: '/concierge/pages/business/index?tab=surplus' },
  { id: 'factoring', category: 'business', icon: 'cashadd', label: 'Факторинг и должники', action: 'route', value: '/concierge/pages/business/index' },
  { id: 'supplier', category: 'business', icon: 'repeat', label: 'Переговоры с поставщиком', action: 'route', value: '/concierge/pages/business/index?tab=nego' },

  { id: 'spending', category: 'analytics', icon: 'chartgraph', label: 'Аналитика расходов', action: 'insight', value: 'spending' },
  { id: 'recap', category: 'analytics', icon: 'chat', label: 'AI Recap года', action: 'recap' },
  { id: 'history', category: 'analytics', icon: 'history', label: 'История решений AI', action: 'route', value: '/concierge/pages/history/index' },
  { id: 'xray', category: 'analytics', icon: 'chartgraph', label: 'X-Ray последнего решения', action: 'route', value: '/concierge/pages/xray/index' },
  { id: 'matrix', category: 'analytics', icon: 'calculator', label: 'Сценарии и evals', action: 'route', value: '/concierge/pages/matrix/index' },
  { id: 'pilot', category: 'analytics', icon: 'chartgraph', label: 'Экономика пилота', action: 'route', value: '/concierge/pages/pilot/index' },

  { id: 'settings', category: 'settings', icon: 'settings', label: 'Настройки подсказок', action: 'route', value: '/concierge/pages/settings/index' },
  { id: 'consent', category: 'settings', icon: 'shield', label: 'Согласие и частота подсказок', action: 'route', value: '/concierge/pages/settings/index' },
  { id: 'language', category: 'settings', icon: 'chat', label: 'Язык и голосовой ввод', action: 'route', value: '/concierge/pages/settings/index' },
  { id: 'onboarding', category: 'settings', icon: 'chat', label: 'Онбординг по функциям', action: 'route', value: '/concierge/pages/onboarding/index' }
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
  toolCategory: 'all',
  data: {
    name: '',
    safeText: '',
    th: themeCls(),
    suggest: [] as Suggest[],
    categories: [] as { id: string; label: string; active: boolean }[],
    tools: [] as ChatTool[],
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
    this.renderToolPanel();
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
  renderToolPanel() {
    const category = this.toolCategory;
    const tools = category === 'all' ? TOOL_CATALOG : TOOL_CATALOG.filter((tool) => tool.category === category);
    this.setData({
      categories: TOOL_CATEGORIES.map((item) => ({ ...item, active: item.id === category })),
      tools
    });
  },
  onToolCategory(e: any) {
    this.toolCategory = e.currentTarget.dataset.id;
    this.renderToolPanel();
  },
  onTool(e: any) {
    const tool = TOOL_CATALOG.filter((item) => item.id === e.currentTarget.dataset.id)[0];
    if (!tool) return;
    if (tool.action === 'route') {
      my.navigateTo({ url: tool.value || '/concierge/pages/home/index' });
      return;
    }
    if (tool.action === 'statement') {
      this.onImportStatement();
      return;
    }
    if (tool.action === 'recap') {
      this.onRecap();
      return;
    }
    if (tool.action === 'insight') {
      this.onLocalInsight(tool.value || 'spending');
      return;
    }
    if (tool.value) this.ask(tool.value);
  },
  onLocalInsight(kind: string) {
    const operations = store.feed(personaById(store.personaId()).id);
    const profile = profileFromOperations(operations);
    if (kind === 'cashback') {
      const value = estimatedMonthlyCashback(profile);
      this.push({ id: 0, me: false, text: 'По локальной демо-ленте ориентир кешбэка — около ' + plain(value) + ' в месяц. Это оценка по синтетическим операциям и демонстрационной ставке, не банковское предложение.', tag: 'Расчёт на устройстве' });
      return;
    }
    const top = profile.categories[0];
    this.push({
      id: 0,
      me: false,
      text: top
        ? 'В локальной ленте ' + plainCount(profile.opsCount) + ' расходов на ' + plain(profile.spendTotal) + '. Больше всего — «' + top.label + '»: ' + plain(top.total) + ' (' + Math.round(top.share * 100) + '%). Демо-профиль считает стартовые операции как последние 90 дней.'
        : 'В выписке пока нет расходов для анализа. Загрузите CSV-выписку или проведите демо-операцию.',
      tag: 'Аналитика на устройстве'
    });
  },
  onRecap() {
    const operations = store.feed(personaById(store.personaId()).id);
    const profile = profileFromOperations(operations);
    const top = profile.categories[0];
    this.push({
      id: 0,
      me: false,
      text: 'AI Recap 2026 · по локальной демо-ленте: ' + plainCount(operations.length) + ' операций, расходы ' + plain(profile.spendTotal) + ', поступления ' + plain(profile.incomeTotal) + '.' + (top ? ' Главная категория — «' + top.label + '», ' + plain(top.total) + ' (' + Math.round(top.share * 100) + '%).' : '') + ' Это синтетическая сводка, а не полная история года.',
      tag: 'AI Recap · офлайн'
    });
  },
  async onImportStatement() {
    try {
      const file = await device.pickFile();
      const getFs = (my as any).getFileSystemManager;
      if (typeof getFs !== 'function') throw new Error('Чтение файлов недоступно');
      const fs = getFs.call(my);
      const contents = await new Promise<string>((resolve, reject) => {
        fs.readFile({
          filePath: file.path,
          encoding: 'utf8',
          success: (result: any) => resolve(typeof result.data === 'string' ? result.data : ''),
          fail: reject
        });
      });
      const operations = parseStatementCsv(contents, 'statement-' + Date.now().toString(36));
      if (!operations.length) {
        this.push({ id: 0, me: false, text: 'Не нашёл строки выписки. Подойдёт CSV или TSV с колонками «дата», «описание» и «сумма». Файл не отправляется в сеть.', tag: 'Локальный импорт' });
        return;
      }
      const persona = personaById(store.personaId());
      store.importOperations(persona.id, operations);
      const profile = profileFromOperations(operations);
      const categories = profile.categories.slice(0, 4).map((c) => c.label + ' — ' + plainCount(c.count) + ' операций, ' + plainCount(c.total) + ' ₸').join('\n');
      const name = file.name || 'выписка.csv';
      this.push({
        id: 0,
        me: false,
        text: 'Разобрал «' + name + '» прямо на устройстве. В выписке ' + plainCount(operations.length) + ' операций, расходы ' + plainCount(profile.spendTotal) + ' ₸, поступления ' + plainCount(profile.incomeTotal) + ' ₸.' + (categories ? '\n\n' + categories : ''),
        tag: 'CSV · обработано локально'
      });
    } catch (error) {
      if (!isCancelled(error)) snackbar.showSuccess('Не удалось прочитать выписку. Выберите CSV или TSV файл.');
    }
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
