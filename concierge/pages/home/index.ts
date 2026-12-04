import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { identityBridge, paymentBridge, hasSdk } from '@shared/api/platform';
import { plain, signed, total, dayMonth, addDays, SOURCE_LABEL } from '../../core/engine';
import type { Mode, Service, Forecast, Decision } from '../../core/engine';
import { personaById, personasOf, buildEvent, simTitle } from '../../core/data';
import type { FeedOp, SimToggles } from '../../core/data';
import { store, nowTime } from '../../core/store';
import { runPipeline, refineSmart } from '../../core/pipeline';
import type { Outcome } from '../../core/pipeline';
import { pack, t } from '../../core/i18n';
import type { Lang } from '../../core/i18n';

// Главная AI-консьержа: M-01…M-09, сценарии S-01…S-04.
// Решение принимает конвейер (pipeline.ts), экран только показывает его.
// Защита от гонок: каждый прогон получает токен; ответ старого токена
// (сменили режим во время запроса) отбрасывается — чек-лист п.5.

type Island = 'idle' | 'busy' | 'ready' | 'silent' | 'done';

interface CardVM {
  kind: 'travel' | 'cashgap';
  reason: string;
  city?: string;
  deficitText?: string;
  payrollText?: string;
  inDays?: number;
  dateText?: string;
  balanceText?: string;
}

const TILES = [
  { id: 'agent', emoji: '💬', title: 'Скажи консьержу', sub: 'Несколько операций одной фразой, RU/KK', ids: 'I-01 I-03', url: '/concierge/pages/agent/index' },
  { id: 'toy', emoji: '🎉', title: 'Той-касса', sub: 'Сбор с родни, бюджет, партнёры', ids: 'I-07 I-08', url: '/concierge/pages/toy/index' },
  { id: 'family', emoji: '👨‍👩‍👧', title: 'Семья', sub: 'Книга подарков, родители, доверенность', ids: 'I-09 I-11', url: '/concierge/pages/family/index' },
  { id: 'guard', emoji: '🛡', title: 'Антифрод-ангел', sub: 'Проверка подозрительной операции', ids: 'S-05', url: '/concierge/pages/guard/index' },
  { id: 'afford', emoji: '🚗', title: 'Потяну ли?', sub: 'Бюджет на 24 месяца по тратам', ids: 'I-13', url: '/concierge/pages/afford/index' },
  { id: 'money', emoji: '🎯', title: 'Цели и привычки', sub: 'Копилка под цель, автоплатёж', ids: 'I-04 I-05', url: '/concierge/pages/money/index' },
  { id: 'receipt', emoji: '🧾', title: 'Чек по фото', sub: 'Разделить счёт по позициям', ids: 'I-02', url: '/concierge/pages/receipt/index' },
  { id: 'subs', emoji: '✂️', title: 'AI-переговорщик', sub: 'Подписки, chargeback, отсрочка', ids: 'I-14', url: '/concierge/pages/money/index?tab=subs' },
  { id: 'biz', emoji: '🏪', title: 'Агент продавца', sub: 'Выручка, долги, свободный остаток', ids: 'I-15 S-06 I-16', url: '/concierge/pages/business/index' },
  { id: 'xray', emoji: '🔬', title: 'Под капотом', sub: 'Журнал решения и инструментов', ids: 'X-01 G-07', url: '/concierge/pages/xray/index' },
  { id: 'pilot', emoji: '📈', title: 'Экономика пилота', sub: 'A/B-допущения и метрики', ids: 'X-02 X-03', url: '/concierge/pages/pilot/index' },
  { id: 'matrix', emoji: '🧪', title: 'Матрица и evals', sub: '24 размеченные операции', ids: 'X-04 G-08', url: '/concierge/pages/matrix/index' },
  { id: 'history', emoji: '🕘', title: 'История', sub: 'Оформленное и скрытое', ids: 'M-12', url: '/concierge/pages/history/index' },
  { id: 'settings', emoji: '⚙️', title: 'Подсказки', sub: 'Согласие, частота, язык', ids: 'M-08 M-10', url: '/concierge/pages/settings/index' }
];

const HINTS_TRAVEL = ['Полис уже есть, оставь интернет', 'Добавь трансфер', 'Сақтандыру керек емес', 'Убери это'];

function feedVM(op: FeedOp, fresh: boolean) {
  return { id: op.id, title: op.title, subtitle: op.subtitle, icon: op.icon, amountText: (op.amount > 0 ? '+' : '−') + plain(op.amount), positive: op.amount > 0, fresh };
}

BccPage({
  timers: [] as any[],
  token: 0,
  outcome: null as Outcome | null,
  services: [] as Service[],
  selected: [] as string[],
  eventKey: '',
  shownAt: 0,
  refines: [] as { text: string; result: string; source: 'live' | 'demo' }[],

  data: {
    tr: pack('ru'),
    lang: 'ru' as Lang,
    mode: 'b2c' as Mode,
    modeIndex: 0,
    modeItems: [] as { id: number; label: string }[],
    personas: [] as { id: string; name: string; role: string; active: boolean }[],
    persona: { name: '', role: '', initials: '' },
    balanceText: '',
    signedIn: '',
    feed: [] as ReturnType<typeof feedVM>[],

    island: 'idle' as Island,
    islandTitle: '',
    islandSub: '',
    liveSteps: [] as { id: string; title: string; detail: string; done: boolean }[],

    card: null as CardVM | null,
    services: [] as { id: string; title: string; note: string; priceText: string; checked: boolean; optional: boolean }[],
    total: 0,
    totalText: '',
    totalBump: false,
    version: 1,
    facts: [] as { id: number; label: string; value: string; ok: boolean; sourceText: string }[],
    showWhy: false,
    bars: [] as { id: string; label: string; valueText: string; h: number; tone: string; delay: number }[],

    draft: '',
    hints: HINTS_TRAVEL,
    refining: false,
    refineNote: '',
    refineAsk: false,
    refineSource: 'demo',
    refineWhy: '',
    listening: false,

    paying: false,
    confirmOpen: false,
    confirmTitle: '',
    confirmText: '',
    confirmCta: '',
    errorOpen: false,
    errorText: '',
    result: null as null | { title: string; lines: string[]; receiptNo: string; totalText: string; channel: string },

    sim: { title: '', subtitle: '', amountText: '', letter: '' },
    toggles: [] as { id: keyof SimToggles; label: string; on: boolean }[],
    fired: false,
    consentOpen: false,
    tiles: TILES
  },

  sim: { receipt: true, arrival: false, expected: false } as SimToggles,

  onLoad() {
    this.refresh(false);
    if (!store.consentAsked()) this.setData({ consentOpen: true });
    // Вход в песочнице — в фоне, не держим экран (в симуляторе SDK нет, 5 с тайм-аут).
    hasSdk().then((ok) => {
      if (!ok) return;
      identityBridge.getIdentity().then((id) => this.setData({ signedIn: id.firstName || 'клиент' })).catch(() => undefined);
    });
  },

  onShow() {
    // Вернулись из настроек: язык, скрытые — перечитать.
    const lang = store.lang();
    if (lang !== this.data.lang) this.setData({ lang, tr: pack(lang) });
    this.refresh(true);
    if (!store.consentAsked() && !this.data.consentOpen) this.setData({ consentOpen: true });
  },

  onUnload() {
    this.clearTimers();
  },

  clearTimers() {
    this.timers.forEach((id) => clearTimeout(id));
    this.timers = [];
  },
  later(fn: () => void, ms: number) {
    this.timers.push(setTimeout(fn, ms));
  },

  // ── отрисовка режима, персоны, ленты ──
  refresh(keepCard: boolean) {
    const mode = store.mode();
    const lang = store.lang();
    const p = personaById(store.personaId(mode));
    const s = simTitle(p);
    const eventKey = p.id + ':' + this.togglesKey();
    const fired = store.fired(eventKey);
    this.setData({
      lang,
      tr: pack(lang),
      mode,
      modeIndex: mode === 'b2c' ? 0 : 1,
      modeItems: [
        { id: 0, label: t('me', lang) },
        { id: 1, label: t('biz', lang) }
      ],
      personas: personasOf(mode).map((x) => ({ id: x.id, name: x.name, role: x.role, active: x.id === p.id })),
      persona: { name: p.name, role: p.role, initials: p.initials },
      feed: store.feed(p.id).map((op, i) => feedVM(op, i === 0 && fired)),
      sim: { title: s.title, subtitle: s.subtitle, amountText: plain(s.amount), letter: s.title.charAt(0) },
      toggles: this.toggleVMs(mode),
      fired
    });
    this.countTo(store.balance(p.id));
    if (!keepCard) this.idle();
  },

  toggleVMs(mode: Mode) {
    if (mode === 'b2c')
      return [
        { id: 'receipt' as const, label: 'Есть квитанция маршрута', on: this.sim.receipt },
        { id: 'arrival' as const, label: 'Есть время прилёта', on: this.sim.arrival }
      ];
    return [{ id: 'expected' as const, label: 'Ожидается поступление', on: this.sim.expected }];
  },
  togglesKey(): string {
    return (this.sim.receipt ? 'r' : '-') + (this.sim.arrival ? 'a' : '-') + (this.sim.expected ? 'e' : '-');
  },

  idle() {
    this.clearTimers();
    this.token++;
    this.outcome = null;
    this.setData({
      island: 'idle',
      islandTitle: t('watching', store.lang()),
      islandSub: store.prefs().consent ? (store.prefs().hintsOn ? 'Подсказки включены' : 'Подсказки выключены') : 'Нет согласия на подсказки',
      liveSteps: [],
      card: null,
      result: null,
      showWhy: false,
      refineNote: '',
      draft: '',
      paying: false
    });
  },

  // Плавный счётчик баланса (count-up).
  shown: 0,
  countTo(target: number) {
    const from = this.shown || target;
    this.shown = target;
    if (from === target) {
      this.setData({ balanceText: plain(target) });
      return;
    }
    const frames = 14;
    for (let i = 1; i <= frames; i++) {
      const k = 1 - Math.pow(1 - i / frames, 3);
      const v = Math.round(from + (target - from) * k);
      this.later(() => this.setData({ balanceText: plain(v) }), i * 40);
    }
  },

  // ── M-01 ──
  onMode(id: number) {
    store.setMode(id === 0 ? 'b2c' : 'b2b');
    this.shown = 0;
    this.refresh(false);
  },
  onPersona(e: any) {
    store.setPersona(e.currentTarget.dataset.id);
    this.shown = 0;
    this.refresh(false);
  },
  onLang() {
    const lang: Lang = this.data.lang === 'ru' ? 'kk' : 'ru';
    store.setLang(lang);
    this.refresh(true);
    this.setIslandText();
  },
  setIslandText() {
    const lang = store.lang();
    const i = this.data.island;
    if (i === 'idle') this.setData({ islandTitle: t('watching', lang) });
    if (i === 'busy') this.setData({ islandTitle: t('thinking', lang) });
    if (i === 'ready') this.setData({ islandTitle: t('ready', lang) + ' · ' + this.data.totalText });
    if (i === 'silent') this.setData({ islandTitle: t('silent', lang) });
  },

  // ── M-02 пульт ──
  onToggle(e: any) {
    const id = e.currentTarget.dataset.id as keyof SimToggles;
    this.sim[id] = !this.sim[id];
    if (id === 'arrival' && this.sim.arrival) this.sim.receipt = true;
    if (id === 'receipt' && !this.sim.receipt) this.sim.arrival = false;
    this.refresh(false);
  },
  onReset() {
    store.reset();
    this.sim = { receipt: true, arrival: false, expected: false };
    this.shown = 0;
    this.refresh(false);
    snackbar.showSuccess('Демо сброшено: баланс и история как в начале');
  },

  onSimulate() {
    const mode = store.mode();
    const p = personaById(store.personaId(mode));
    const s = simTitle(p);
    const eventKey = p.id + ':' + this.togglesKey();
    const opId = 'op-' + Date.now().toString(36);
    const ok = store.applyPayment(p.id, eventKey, { id: opId, title: s.title, subtitle: s.subtitle, amount: -s.amount, icon: s.title.charAt(0) });
    if (!ok) return;
    this.eventKey = eventKey;
    this.refines = [];
    this.refresh(true);

    const event = buildEvent(p, opId, store.balance(p.id) + s.amount, this.sim);
    const outcome = runPipeline(event, store.prefs());
    this.outcome = outcome;
    const token = ++this.token;
    const started = Date.now();

    // M-03: остров «думает» и показывает шаги конвейера по мере готовности.
    this.setData({ island: 'busy', islandTitle: t('thinking', store.lang()), islandSub: s.title + ' · ' + plain(s.amount), liveSteps: [], card: null, result: null });
    outcome.steps.forEach((st, i) => {
      this.later(() => {
        if (token !== this.token) return;
        const list = this.data.liveSteps.map((x) => ({ ...x, done: true }));
        list.push({ id: st.id, title: st.title, detail: st.detail, done: false });
        this.setData({ liveSteps: list });
      }, 250 + i * 420);
    });
    this.later(() => {
      if (token !== this.token) return; // режим сменили — ответ устарел
      this.present(outcome, p.name, Date.now() - started);
    }, 250 + outcome.steps.length * 420 + 200);
  },

  present(o: Outcome, personaName: string, uiMs: number) {
    const d = o.decision;
    const facts = d.facts.map((f, i) => ({ id: i, label: f.label, value: f.value, ok: f.ok, sourceText: SOURCE_LABEL[f.source] }));
    this.saveRun(o, personaName, d.kind === 'show' ? 'Показана карточка' : 'Промолчал: ' + d.reason, uiMs);

    if (d.kind === 'skip') {
      store.count('skipped');
      store.addHistory({ mode: store.mode(), kind: 'skipped', title: 'Промолчал', lines: [d.reason], amount: 0 });
      this.setData({ island: 'silent', islandTitle: t('silent', store.lang()), islandSub: d.reason, liveSteps: [], facts });
      return;
    }
    store.markShown();
    this.shownAt = Date.now();
    this.services = o.services;
    this.selected = o.selected.slice();
    if (d.category === 'travel') {
      const r = this.outcome && this.outcome.decision.facts.filter((f) => f.label === 'Маршрут')[0];
      this.setData({ card: { kind: 'travel', reason: d.reason, city: r ? r.value.split(', ').pop() : '' }, version: 1, facts, hints: HINTS_TRAVEL, refineNote: '' });
      this.renderServices(false);
    } else {
      const f = o.forecast as Forecast;
      const pr = personaById(store.personaId()).payroll;
      const inDays = pr ? pr.inDays : 5;
      this.setData({
        card: {
          kind: 'cashgap',
          reason: d.reason,
          deficitText: plain(f.deficit),
          payrollText: plain(f.payroll),
          inDays,
          dateText: dayMonth(addDays(new Date(), inDays)),
          balanceText: plain(f.balance)
        },
        facts,
        bars: this.barsOf(f)
      });
      this.selected = [];
    }
    this.setData({ island: 'ready', liveSteps: [], islandSub: 'Нажмите, чтобы открыть' });
    this.setIslandText();
  },

  barsOf(f: Forecast) {
    const max = Math.max(f.balance + f.expected, f.payroll, Math.abs(f.after), 1);
    const h = (v: number) => Math.max(4, Math.round((Math.abs(v) / max) * 100));
    return [
      { id: 'b', label: 'Остаток', valueText: plain(f.balance), h: h(f.balance), tone: 'brand', delay: 0 },
      { id: 'e', label: 'Поступит', valueText: plain(f.expected), h: h(f.expected), tone: 'soft', delay: 0.1 },
      { id: 'p', label: 'Зарплата', valueText: '−' + plain(f.payroll), h: h(f.payroll), tone: 'coral', delay: 0.2 },
      { id: 'a', label: 'После', valueText: signed(f.after), h: h(f.after), tone: f.after < 0 ? 'danger' : 'brand', delay: 0.3 }
    ];
  },

  saveRun(o: Outcome, personaName: string, outcome: string, uiMs: number) {
    store.setRun({
      event: o.event,
      personaName,
      decision: o.decision,
      tools: o.tools,
      refines: this.refines.slice(),
      version: this.data.version,
      total: total(this.services, this.selected),
      outcome,
      ms: uiMs,
      at: nowTime(),
      source: store.live() ? 'live' : 'demo'
    });
  },

  renderServices(bump: boolean) {
    const sum = total(this.services, this.selected);
    this.setData({
      services: this.services.map((s) => ({ id: s.id, title: s.title, note: s.note, priceText: plain(s.price), checked: this.selected.indexOf(s.id) >= 0, optional: !!s.optional })),
      total: sum,
      totalText: plain(sum),
      totalBump: bump
    });
    if (bump) this.later(() => this.setData({ totalBump: false }), 400);
    const run = store.run();
    if (run) {
      run.total = sum;
      run.version = this.data.version;
    }
  },

  onIsland() {
    if (this.data.island === 'silent' || this.data.island === 'idle') this.onXray();
  },

  // ── M-04 выбор ──
  onToggleService(e: any) {
    const id = e.currentTarget.dataset.id;
    this.selected = this.selected.indexOf(id) >= 0 ? this.selected.filter((x) => x !== id) : this.selected.concat([id]);
    this.setData({ version: this.data.version + 1 });
    this.renderServices(true);
  },

  // ── M-05 ──
  onWhy() {
    this.setData({ showWhy: !this.data.showWhy });
  },

  // ── M-06 уточнение ──
  onDraft(value: string) {
    this.setData({ draft: value });
  },
  onHint(e: any) {
    this.setData({ draft: e.currentTarget.dataset.text });
    this.onRefine();
  },
  onMic() {
    // M-12: голос заполняет поле. Распознавания речи на телефоне нет —
    // в демо подставляем фразу; в проде запись уходит на бэкенд (Whisper).
    if (this.data.listening) return;
    this.setData({ listening: true });
    const phrase = 'Полис уже есть, оставь интернет';
    this.later(() => {
      let i = 0;
      const step = () => {
        i += 3;
        this.setData({ draft: phrase.slice(0, i) });
        if (i < phrase.length) this.later(step, 30);
        else this.setData({ listening: false });
      };
      step();
    }, 900);
  },
  async onRefine() {
    const text = (this.data.draft || '').trim();
    if (!text || this.data.refining) return;
    const token = this.token;
    this.setData({ refining: true, refineNote: '' });
    const res = await refineSmart(text, this.services, this.selected, store.live());
    if (token !== this.token) return;
    const r = res.r;
    if (r.kind === 'clarify') {
      this.setData({ refining: false, refineNote: r.question, refineAsk: true, refineSource: res.source, refineWhy: res.note || '' });
      this.refines.push({ text, result: 'вопрос: ' + r.question, source: res.source });
    } else {
      this.selected = r.selected;
      this.setData({ refining: false, refineNote: r.note + ' · итог ' + plain(total(this.services, r.selected)), refineAsk: false, refineSource: res.source, refineWhy: res.note || '', draft: '', version: this.data.version + 1 });
      this.refines.push({ text, result: r.note, source: res.source });
      this.renderServices(true);
    }
    const run = store.run();
    if (run) run.refines = this.refines.slice();
  },

  // ── M-07 подтверждение ──
  onConfirm() {
    const card = this.data.card;
    if (!card || this.data.paying) return;
    if (card.kind === 'travel') {
      const names = this.services.filter((s) => this.selected.indexOf(s.id) >= 0).map((s) => s.title);
      this.setData({ confirmOpen: true, confirmTitle: 'Оформить ' + this.data.totalText + '?', confirmText: names.join(' · ') + '. Спишем с карты после подтверждения.', confirmCta: 'Подтвердить' });
    } else {
      this.setData({ confirmOpen: true, confirmTitle: 'Напоминание на ' + card.dateText, confirmText: 'Напомним за 2 дня до зарплаты: нужно ' + card.deficitText + '. Деньги не списываются.', confirmCta: 'Создать' });
    }
  },
  onConfirmNo() {
    this.setData({ confirmOpen: false });
  },
  async onConfirmYes() {
    if (this.data.paying) return; // двойной тап
    const card = this.data.card;
    if (!card) return;
    this.setData({ confirmOpen: false, paying: true });
    const key = this.eventKey + ':v' + this.data.version;
    const prev = store.done(key);
    if (prev) {
      this.showResult(prev.title, prev.lines, prev.total, prev.receiptNo, prev.channel);
      return;
    }
    const receiptNo = 'BCC-' + Date.now().toString().slice(-6);
    const p = personaById(store.personaId());
    if (card.kind === 'cashgap') {
      const lines = ['Напоминание: ' + card.dateText, 'Нужно добавить: ' + card.deficitText, 'Без списаний'];
      store.saveDone(key, { title: 'Напоминание создано', lines, total: 0, receiptNo, channel: 'demo' });
      store.count('reminders');
      store.count('accepted');
      store.addHistory({ mode: 'b2b', kind: 'reminder', title: 'Напоминание о зарплате', lines, amount: 0 });
      this.finishRun('Создано напоминание');
      this.showResult('Напоминание создано', lines, 0, receiptNo, 'demo');
      return;
    }
    const sum = total(this.services, this.selected);
    const token = this.token;
    // M-09: шторка оплаты песочницы, если есть; в симуляторе — мок (демо-квитанция).
    const sandbox = await hasSdk();
    const hold = await paymentBridge.holdAmount({ orderId: Number(receiptNo.slice(4)), totalAmount: sum, description: 'AI-консьерж: пакет поездки' }).catch(() => ({ status: 'timeout' as const }));
    if (token !== this.token) return;
    if (hold.status !== 'held') {
      const text = hold.status === 'cancelled' ? 'Вы закрыли окно оплаты. Ничего не списано.' : hold.status === 'declined' ? 'Банк отказал: ' + (hold as any).reason : 'Платформа не ответила. Ничего не списано, можно повторить.';
      this.setData({ paying: false, errorOpen: true, errorText: text });
      return;
    }
    const lines = this.services.filter((s) => this.selected.indexOf(s.id) >= 0).map((s) => s.title + ' — ' + plain(s.price));
    const channel = sandbox ? 'sandbox' : 'demo';
    store.saveDone(key, { title: 'Пакет оформлен', lines, total: sum, receiptNo, channel });
    store.charge(p.id, { id: 'pk-' + receiptNo, title: 'Пакет поездки', subtitle: 'AI-консьерж · ' + receiptNo, amount: -sum, icon: '✈' });
    store.count('accepted');
    store.addHistory({ mode: 'b2c', kind: 'done', title: 'Пакет поездки', lines, amount: sum });
    this.finishRun('Оформлено ' + plain(sum));
    this.refresh(true);
    this.showResult('Пакет оформлен', lines, sum, receiptNo, channel);
  },
  finishRun(outcome: string) {
    const run = store.run();
    if (run) run.outcome = outcome;
  },
  showResult(title: string, lines: string[], sum: number, receiptNo: string, channel: string) {
    this.setData({ paying: false, card: null, island: 'done', islandTitle: t('done', store.lang()), islandSub: title, result: { title, lines, receiptNo, totalText: sum ? plain(sum) : '0 ₸', channel } });
  },
  onErrorClose() {
    this.setData({ errorOpen: false });
  },
  onCloseResult() {
    this.idle();
  },

  // ── M-08 ──
  onLater() {
    store.addHistory({ mode: store.mode(), kind: 'hidden', title: 'Отложено', lines: [this.data.card ? this.data.card.reason : ''], amount: 0 });
    this.idle();
  },
  onHide() {
    const o = this.outcome;
    if (o) store.hide(o.decision.key, o.decision.reason);
    store.addHistory({ mode: store.mode(), kind: 'hidden', title: 'Скрыто навсегда', lines: [o ? o.decision.reason : ''], amount: 0 });
    this.idle();
    snackbar.showSuccess('Больше не покажу. Вернуть — в «Подсказках»');
  },

  // ── M-10 согласие ──
  onConsentYes() {
    store.setConsent(true);
    this.setData({ consentOpen: false });
    this.idle();
  },
  onConsentNo() {
    store.setConsent(false);
    this.setData({ consentOpen: false });
    this.idle();
  },

  // ── навигация ──
  onXray() {
    my.navigateTo({ url: '/concierge/pages/xray/index' });
  },
  onSettings() {
    my.navigateTo({ url: '/concierge/pages/settings/index' });
  },
  onTile(e: any) {
    my.navigateTo({ url: e.currentTarget.dataset.url });
  },
  onClassic() {
    my.navigateTo({ url: '/pages/index/index' });
  },
  onStarter() {
    my.navigateTo({ url: '/demo/home/index' });
  }
});

// для типов в шаблоне
export type { Decision };
