import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { themeCls } from '../../core/theme';
import { toggleTheme } from '@shared/api/theme';
import { identityBridge, paymentBridge, hasSdk } from '@shared/api/platform';
import { plain, signed, total, dayMonth, addDays, SOURCE_LABEL, liquidityForecast } from '../../core/engine';
import type { Mode, Service, Forecast, Decision } from '../../core/engine';
import { personaById, personasOf, buildEvent, simTitle } from '../../core/data';
import type { FeedOp, SimToggles } from '../../core/data';
import type { Account } from '../../core/accounts';
import { estimatedMonthlyCashback, plainCount, profileFromOperations } from '../../core/analytics';
import { localNotificationUrl, refreshLocalNotifications } from '../../core/local-notifications';
import type { LocalNotification } from '../../core/store';
import { store, nowTime } from '../../core/store';
import { connect, resetRemote, onOnline, isOnline, sync, riskCheck } from '../../core/backend';
import type { FraudCase } from '../../core/fraud';
import { createMoment, refineMoment, selectMoment, expectedMoment, confirmMoment, cancelMoment, toOutcome } from '../../core/moment-api';
import type { MomentDTO, RefineOut } from '../../core/moment-api';
import { runPipeline, refineSmart } from '../../core/pipeline';
import { fraudCheck, scamTransfer } from '../../core/fraud';
import type { Outcome } from '../../core/pipeline';
import { pack, t, trText, trSource } from '../../core/i18n';
import type { Lang } from '../../core/i18n';
import { captureVoice } from '../../core/voice';
import { device, isCancelled } from '@shared/api/device';

// AI Recap: сторис по локальным синтетическим данным персоны.
interface RecapPage {
  id: string;
  icon: string;
  tone: 'emerald' | 'deep' | 'soft';
  kicker: string;
  title: string;
  value: string;
  unit: string;
  body: string;
  foot: string;
  stats: { id: string; label: string; value: string }[];
  bars: { id: string; label: string; pct: string; width: number; top: boolean }[];
}

/** 1 операция, 2 операции, 5 операций. */
function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// Баннер «как на iPhone»: каждое уведомление выезжает сверху один раз за сессию.
const BANNER_ICON: Record<string, string> = {
  txn_travel: 'airplaneup', txn_income: 'kzt', txn_large: 'calculator', interest_cashback: 'cashback',
  interest_spike: 'chartgraph', regular_transfer: 'repeat', regular_utilities: 'communal', inflow_soon: 'history', idle_balance: 'safebox'
};
const BANNER_MS = 5000;
/** Сколько висит один слайд AI Recap до автоперелистывания (как полоска в CSS). */
const RECAP_SLIDE_MS = 6000;
const bannered: Record<string, boolean> = {};

// Главная AI-консьержа: M-01…M-09, сценарии S-01…S-04.
// Решение принимает конвейер (pipeline.ts), экран только показывает его.
// Защита от гонок: каждый прогон получает токен; ответ старого токена
// (сменили режим во время запроса) отбрасывается — чек-лист п.5.

type Island = 'idle' | 'busy' | 'ready' | 'silent' | 'done' | 'alert';

interface CardVM {
  kind: 'travel' | 'cashgap';
  reason: string;
  city?: string;
  deficitText?: string;
  payrollText?: string;
  inDays?: number;
  dateText?: string;
  balanceText?: string;
  /** AI-CFO: прогноз после выплаты отдельно от фактического остатка. */
  afterText?: string;
  expectedText?: string;
  expectedAdded?: boolean;
  covered?: boolean;
}

const TILES = [
  { id: 'agent', short: 'Скажи', emoji: '💬', title: 'Скажи консьержу', sub: 'Несколько операций одной фразой, RU/KK', ids: 'I-01 I-03', url: '/concierge/pages/agent/index' },
  { id: 'toy', short: 'Той-касса', emoji: '🎉', title: 'Той-касса', sub: 'Сбор с родни, бюджет, партнёры', ids: 'I-07 I-08', url: '/concierge/pages/toy/index' },
  { id: 'family', short: 'Семья', emoji: '👨‍👩‍👧', title: 'Семья', sub: 'Книга подарков, родители, доверенность', ids: 'I-09 I-11', url: '/concierge/pages/family/index' },
  { id: 'afford', short: 'Потяну ли?', emoji: '🚗', title: 'Потяну ли?', sub: 'Бюджет на 24 месяца по тратам', ids: 'I-13', url: '/concierge/pages/afford/index' },
  { id: 'money', short: 'Цели', emoji: '🎯', title: 'Цели и привычки', sub: 'Копилка под цель, автоплатёж', ids: 'I-04 I-05', url: '/concierge/pages/money/index' },
  { id: 'receipt', short: 'Чек по фото', emoji: '🧾', title: 'Чек по фото', sub: 'Разделить счёт по позициям', ids: 'I-02', url: '/concierge/pages/receipt/index' },
  { id: 'subs', short: 'Подписки', emoji: '✂️', title: 'AI-переговорщик', sub: 'Подписки, chargeback, отсрочка', ids: 'I-14', url: '/concierge/pages/money/index?tab=subs' },
  { id: 'biz', short: 'Продавец', emoji: '🏪', title: 'Агент продавца', sub: 'Выручка, долги, свободный остаток', ids: 'I-15 S-06 I-16', url: '/concierge/pages/business/index' },
  { id: 'xray', short: 'Под капотом', emoji: '🔬', title: 'Под капотом', sub: 'Журнал решения и инструментов', ids: 'X-01 G-07', url: '/concierge/pages/xray/index' },
  { id: 'pilot', short: 'Пилот', emoji: '📈', title: 'Экономика пилота', sub: 'A/B-допущения и метрики', ids: 'X-02 X-03', url: '/concierge/pages/pilot/index' },
  { id: 'matrix', short: 'Evals', emoji: '🧪', title: 'Матрица и evals', sub: '24 размеченные операции', ids: 'X-04 G-08', url: '/concierge/pages/matrix/index' },
  { id: 'history', short: 'История', emoji: '🕘', title: 'История', sub: 'Оформленное и скрытое', ids: 'M-12', url: '/concierge/pages/history/index' },
  { id: 'settings', short: 'Подсказки', emoji: '⚙️', title: 'Подсказки', sub: 'Согласие, частота, язык', ids: 'M-08 M-10', url: '/concierge/pages/settings/index' }
];


// Сторис-плитки после «AI-момента» (как в прототипе).
const PROMOS: { id: string; title: string; sub: string; icon: string; tone: string; url: string; live?: boolean; seen?: boolean }[] = [
  { id: 'recap', title: 'AI Recap', sub: 'Ваши 90 дней в цифрах', icon: 'chat', tone: 'ai', url: '' },
  { id: 'moment', title: 'AI-момент', sub: 'Рейс в Стамбул 15 мая', icon: 'airplaneup', tone: 'ai', url: '', live: true },
  { id: 'cashback', title: 'Кешбэк деньгами', sub: '', icon: 'cashback', tone: 'green', url: '' },
  { id: 'credit', title: 'Кредит наличными', sub: 'Условия под вас', icon: 'calculator', tone: 'neutral', url: '/concierge/pages/afford/index' },
  { id: 'premium', title: 'Премиальные карты', sub: 'Залы и страховка', icon: 'card', tone: 'gold', url: '' },
  { id: 'cards', title: 'Карты для всех', sub: 'Подберите свою', icon: 'card', tone: 'blue', url: '' }
];

// Экраны для жюри — в демо-панели, чтобы не мешали «банку».
const JURY = [
  { id: 'xray', emoji: '🔬', title: 'Под капотом', url: '/concierge/pages/xray/index' },
  { id: 'pilot', emoji: '📈', title: 'Пилот', url: '/concierge/pages/pilot/index' },
  { id: 'matrix', emoji: '🧪', title: 'Evals', url: '/concierge/pages/matrix/index' },
  { id: 'history', emoji: '🕘', title: 'История AI', url: '/concierge/pages/history/index' },
  { id: 'settings', emoji: '⚙️', title: 'Подсказки', url: '/concierge/pages/settings/index' },
  { id: 'starter', emoji: '🧰', title: 'Витрина', url: '/demo/home/index' }
];

const TABS = [
  { id: 'home', ico: 'home', title: 'Главная' },
  { id: 'transfers', ico: 'transfer', title: 'Переводы' },
  { id: 'payments', ico: 'kzt', title: 'Платежи' },
  { id: 'history', ico: 'history', title: 'История' },
  { id: 'services', ico: 'products', title: 'Сервисы' }
];

// Быстрые действия главной: иконки ДС, без эмодзи.
const ACTIONS = [
  { id: 'qr', icon: 'qr', title: 'QR' },
  { id: 'ai', icon: 'chat', title: 'AI-консьерж' },
  { id: 'fraud', icon: 'shield', title: 'Антифрод' },
  { id: 'transfer', icon: 'transfer', title: 'Перевести' }
];

/** Короткий текст причины для чипа (M-05). */
function chipText(label: string, value: string): string {
  if (value.length <= 3) return label + ': ' + value;
  if (value.length > 22) return label;
  return value;
}

/** Дней до конца месяца, включая сегодня. */
function daysLeftInMonth(d: Date): number {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Math.max(1, last - d.getDate() + 1);
}

interface Sheet {
  open: () => Promise<void>;
  close: () => Promise<void>;
}

const HINTS_TRAVEL = ['Полис уже есть, оставь интернет', 'Добавь трансфер', 'Сақтандыру керек емес', 'Убери это'];

// Иконка операции по категории — глиф из иконочного шрифта ДС.
function opIcon(op: FeedOp): string {
  const t = (op.title + ' ' + op.subtitle).toLowerCase();
  const map: [RegExp, string][] = [
    [/авиа|air|fly|рейс|пакет поездки/, 'airplaneup'],
    [/кафе|кофе|starbucks|coffee/, 'restaurant'],
    [/такси|yandex go|uber/, 'taxi'],
    [/зарплат|зачислен|пополнен/, 'briefcase'],
    [/одежд|zara|магазин|mega/, 'clothes'],
    [/супермаркет|magnum|small|продукт/, 'cart'],
    [/аренд/, 'rent'],
    [/коммунал|алсеко/, 'communal'],
    [/между своими|депозит/, 'betweenyouraccs'],
    [/перевод/, 'transfer']
  ];
  for (let i = 0; i < map.length; i++) if (map[i][0].test(t)) return map[i][1];
  return op.amount > 0 ? 'cashadd' : 'card';
}

function feedVM(op: FeedOp, fresh: boolean) {
  return { id: op.id, title: op.title, subtitle: op.subtitle, icon: opIcon(op), amountText: (op.amount > 0 ? '+' : '−') + plain(op.amount), positive: op.amount > 0, fresh };
}

BccPage({
  timers: [] as any[],
  token: 0,
  outcome: null as Outcome | null,
  services: [] as Service[],
  selected: [] as string[],
  eventKey: '',
  /** Решение бэкенда по этой операции (G-01…G-05). Пусто — локальный конвейер (demo). */
  momentId: '',
  /** Сколько кандидатов детектор рассмотрел и не предложил (для ответа «почему» в чате). */
  skippedN: 0,
  /** Профиль локальных синтетических операций. */
  profile: null as ReturnType<typeof profileFromOperations> | null,
  profileFor: '',
  shownAt: 0,
  refines: [] as { text: string; result: string; source: 'live' | 'demo' | 'rules' }[],
  sheet: null as Sheet | null,
  sheetShown: false,
  recapSheet: null as Sheet | null,
  recapTimer: 0 as any,
  pendingMomentRun: false,
  recapPages: [] as RecapPage[],
  capFlash: false,
  banQ: [] as LocalNotification[],
  banTimer: 0 as any,
  banY: 0,

  data: {
    /** Кто принял решение: бэкенд или демо на телефоне (G-06). */
    decisionSrc: 'demo' as 'backend' | 'demo',
    decisionNote: '',
    pushUnread: 0,
    themeSpin: false,
    banner: null as null | { id: string; title: string; body: string; target: LocalNotification['target']; icon: string },
    bannerOn: false,
    pushTop: null as { id: string; title: string; cta: string } | null,
    dataSrc: 'demo' as 'live' | 'demo' | 'wait',
    tr: pack('ru'),
    lang: 'ru' as Lang,
    mode: 'b2c' as Mode,
    modeIndex: 0,
    modeItems: [] as { id: number; label: string }[],
    personas: [] as { id: string; name: string; role: string; active: boolean }[],
    persona: { name: '', role: '', initials: '' },
    balanceText: '',
    bizDays: 5,
    bizGapText: '',
    bizSupplierText: '',
    bizCovered: false,
    bizBusy: false,
    bizAnalyzed: false,
    bizProgress: 0,
    bizSteps: [] as { id: string; label: string; value: string; done: boolean; active: boolean }[],
    signedIn: '',
    feed: [] as ReturnType<typeof feedVM>[],

    island: 'idle' as Island,
    th: themeCls(),
    capState: 'rest',
    capTitle: 'AI-консьерж',
    capSub: '',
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
    tiles: TILES,
    actions: ACTIONS,
    safe: { label: '', value: '' },
    pultOpen: false,
    chips: [] as { id: number; text: string }[],
    promos: PROMOS,
    recapOpen: false,
    recapPage: 0,
    recapH: 600,
    recapCur: [] as RecapPage[],
    recapPaused: false,
    recapPages: [] as RecapPage[],
    recapProgress: [] as { id: number; active: boolean; done: boolean }[],
    jury: JURY,
    momentTile: 'Слежу за операциями',
    momentText: '',
    momentTitle: '',
    sheetQuestion: '',
    insight: 'Траты в норме',
    segs: [] as { id: string; w: number; tone: string }[],
    cashbackText: '',
    faces: [] as string[],
    facesMore: 0,
    cards: [] as any[],
    accs: [] as any[],
    deps: [] as any[],
    hideBalance: false,
    cardsOpen: true,
    tabs: TABS,
    factsOk: 0,
    factsAll: 0,
    decisionMs: 1,
    matchText: '90%',
    sheetH: 560
  },

  sim: { receipt: true, arrival: false, expected: false } as SimToggles,
  offOnline: null as null | (() => void),

  onLoad() {
    // Шторка — ~80% высоты экрана, но не меньше 480.
    try {
      const h = my.getSystemInfoSync().windowHeight;
      if (h) this.setData({ sheetH: Math.max(480, Math.round(h * 0.8)) });
    } catch (e) {
      /* оставляем 560 */
    }
    this.refresh(false);
    this.pull();
    // Бэкенд проснулся позже старта (Render) — подтягиваем его счета без перезахода.
    this.offOnline = onOnline(() => this.syncBackend());
    // Первый запуск — онбординг открывается из onReady: из onLoad стартовой страницы
    // mPaaS молча отклоняет navigateTo. Согласие спрашивается на его последнем слайде.
    if (store.onboarded() && !store.consentAsked()) this.setData({ consentOpen: true });
    // Вход в песочнице — в фоне, не держим экран (в симуляторе SDK нет, 5 с тайм-аут).
    hasSdk().then((ok) => {
      if (!ok) return;
      identityBridge.getIdentity().then((id) => this.setData({ signedIn: id.firstName || 'клиент' })).catch(() => undefined);
    });
  },

  onShow() {
    // Тап по «назад» в верхнем углу не должен «провалиться» в капсулу на том же месте.
    this.navLock = true;
    setTimeout(() => (this.navLock = false), 500);
    // Вернулись из настроек: язык, скрытые — перечитать.
    const lang = store.lang();
    if (lang !== this.data.lang) this.setData({ lang, tr: pack(lang) });
    this.refresh(true);
    this.pull();
    this.syncBackend();
    this.setData({ th: themeCls() });
    this.syncCap();
    // Вернулись из чата о поездке: там могли поменять состав того же черновика.
    this.pullDraft();
    // Вернулись из чата о поездке: уточнение применяем к пакету и показываем карточку.
    const h = store.takeHandoff();
    if (h && this.data.card) {
      if (h.kind === 'refine' && h.text) {
        this.setData({ draft: h.text });
        this.onRefine();
      }
      this.later(() => this.openSheet(), 350);
    }
    // Вернулись с проверки антифрода: случай закрыт — остров снова в покое.
    if (this.data.island === 'alert' && !store.fraud()) this.idle();
    if (!store.onboarded()) this.openFirstOnboarding(0);
    else if (!store.consentAsked() && !this.data.consentOpen) this.setData({ consentOpen: true });
  },

  onUnload() {
    this.clearTimers();
    clearTimeout(this.recapTimer);
    if (this.offOnline) this.offOnline();
    this.offOnline = null;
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
    const bizBalance = store.balance(p.id);
    const payroll = p.payroll ? p.payroll.amount : 0;
    const rent = p.rent ? p.rent.amount : 0;
    const expected = this.sim.expected ? (p.expected || 0) : 0;
    const forecastGap = Math.max(0, rent + payroll - bizBalance - expected);
    const supplierSpend = store.feed(p.id).filter((op) => op.amount < 0).reduce((sum, op) => sum + Math.abs(op.amount), 0);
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
      bizDays: p.payroll ? p.payroll.inDays : 5,
      bizGapText: plain(forecastGap),
      bizSupplierText: plain(supplierSpend),
      bizCovered: forecastGap === 0,
      feed: store.feed(p.id).map((op, i) => feedVM(op, i === 0 && fired)),
      sim:
        mode === 'b2c' && this.sim.scam
          ? { title: 'Перевод: Ахметов Р.', subtitle: 'новая карта · во время звонка', amountText: plain(480000), letter: '→' }
          : { title: s.title, subtitle: s.subtitle, amountText: plain(s.amount), letter: s.title.charAt(0) },
      toggles: this.toggleVMs(mode),
      fired
    });
    this.countTo(store.balance(p.id));
    this.setData({ safe: this.safeOf(mode, store.balance(p.id), p.payroll) });
    this.renderWidgets(mode, store.balance(p.id), store.feed(p.id));
    this.profile = profileFromOperations(store.feed(p.id));
    this.profileFor = p.id;
    this.applyProfile();
    if (!keepCard) this.idle();
  },

  // «Можно тратить в день»: остаток ÷ дней до конца месяца (B2C);
  // для бизнеса — сколько останется после ближайшей зарплаты.
  safeOf(mode: Mode, balance: number, payroll?: { amount: number; inDays: number }) {
    const lang = store.lang();
    if (mode === 'b2b' && payroll) return { label: t('safeBiz', lang) + ' · ' + payroll.inDays + ' дн.', value: signed(balance - payroll.amount) };
    const days = daysLeftInMonth(new Date());
    return { label: t('safeDay', lang) + ' · ' + days + ' дн.', value: plain(Math.floor(balance / days / 100) * 100) };
  },

  // Виджеты и карты из ленты персоны: доли трат, кешбэк 1,5% от трат (демо-ставка).
  renderWidgets(mode: Mode, balance: number, feed: FeedOp[]) {
    const spends = feed.filter((o) => o.amount < 0).sort((a, b) => a.amount - b.amount);
    const tones = ['blue', 'green', 'yellow', 'coral'];
    const pid = store.personaId(mode);
    const merchants: string[] = [];
    spends.forEach((op) => {
      if (op.title && merchants.indexOf(op.title) < 0) merchants.push(op.title);
    });
    const profile = profileFromOperations(feed);
    this.profile = profile;
    this.profileFor = pid;
    const faces = merchants.slice(0, 3).map((name) => name.charAt(0).toUpperCase());
    const vm = (a: Account) => ({
      id: a.id,
      last: a.last,
      name: a.name,
      brand: a.brand,
      sumText: plain(a.balance),
      tone: a.tone,
      rate: a.rate ? a.rate + '%' : '',
      gain: a.rate ? '+' + plain(Math.round((a.balance * a.rate) / 100 / 12 / 10) * 10) + '/мес' : ''
    });
    const all = store.accounts(pid);
    const cards = all.filter((a) => a.kind === 'card').map(vm);
    const accs = all.filter((a) => a.kind === 'account').map(vm);
    const deps = all.filter((a) => a.kind === 'deposit').map(vm);
    this.setData({
      segs: profile.categories.slice(0, 4).map((c, i) => ({ id: c.category, w: Math.max(1, Math.round(c.share * 10)), tone: tones[i] })),
      cashbackText: plain(estimatedMonthlyCashback(profile)),
      faces,
      facesMore: Math.max(0, merchants.length - faces.length),
      cards,
      accs,
      deps
    });
  },

  toggleVMs(mode: Mode) {
    if (mode === 'b2c')
      return [
        { id: 'receipt' as const, label: 'Есть квитанция маршрута', on: this.sim.receipt && !this.sim.scam },
        { id: 'arrival' as const, label: 'Есть время прилёта', on: this.sim.arrival && !this.sim.scam },
        { id: 'scam' as const, label: '📞 Перевод мошеннику (антифрод)', on: !!this.sim.scam }
      ];
    return [{ id: 'expected' as const, label: 'Ожидается поступление', on: this.sim.expected }];
  },
  togglesKey(): string {
    return (this.sim.receipt ? 'r' : '-') + (this.sim.arrival ? 'a' : '-') + (this.sim.expected ? 'e' : '-') + (this.sim.scam ? 's' : '-');
  },

  idle() {
    this.capFlash = false;
    this.clearTimers();
    this.token++;
    this.outcome = null;
    this.momentId = '';
    this.skippedN = 0;
    store.setTripDraft(null);
    this.closeSheet();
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
      paying: false,
      chips: [],
      momentTile: 'Слежу за операциями',
      momentTitle: '',
      insight: this.profileInsight() || (store.mode() === 'b2c' ? 'Траты в норме' : 'Касса под контролем')
    });
    this.syncCap();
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
    this.syncBackend();
    this.shown = 0;
    this.refresh(false);
    this.pull();
    if (id === 1) this.startBizAnalysis();
    else {
      this.bizRunToken = (this.bizRunToken || 0) + 1;
      this.setData({ bizBusy: false, bizAnalyzed: false, bizProgress: 0, bizSteps: [] });
    }
  },
  /** Бэкенд доступен — счета и лента профиля с него; нет — экран остаётся на демо-данных. */
  syncBackend() {
    const pid = store.personaId();
    connect(pid)
      .then((ok) => {
        if (ok && pid === store.personaId()) this.refresh(true);
      })
      .catch((e) => console.error('[home] backend sync', e));
  },
  onPersona(e: any) {
    store.setPersona(e.currentTarget.dataset.id);
    this.syncBackend();
    this.shown = 0;
    this.refresh(false);
    this.pull();
    if (store.mode() === 'b2b') this.startBizAnalysis();
  },
  bizRunToken: 0,
  startBizAnalysis() {
    if (store.mode() !== 'b2b') return;
    const token = ++this.bizRunToken;
    const p = personaById(store.personaId('b2b'));
    const feed = store.feed(p.id);
    const balance = store.balance(p.id);
    const duties = (p.payroll ? p.payroll.amount : 0) + (p.rent ? p.rent.amount : 0);
    const steps = [
      { id: 'feed', label: 'Сверяю счета и операции', value: feed.length + ' операций', done: false, active: false },
      { id: 'duties', label: 'Проверяю ближайшие платежи', value: plain(duties) + ' ₸', done: false, active: false },
      { id: 'balance', label: 'Считаю выручку и свободный остаток', value: plain(balance) + ' ₸', done: false, active: false },
      { id: 'moment', label: 'Формирую AI-момент', value: 'прогноз и варианты', done: false, active: false }
    ];
    this.setData({ bizAnalyzed: false, bizBusy: true, bizProgress: 0, bizSteps: steps.map((s, i) => ({ ...s, active: i === 0 })) });
    steps.forEach((_step, i) => {
      this.later(() => {
        if (token !== this.bizRunToken || store.mode() !== 'b2b') return;
        const next = steps.map((s, j) => ({ ...s, done: j < i, active: j === i }));
        this.setData({ bizSteps: next, bizProgress: Math.round((i / steps.length) * 100) });
        if (i === steps.length - 1) this.later(() => {
          if (token !== this.bizRunToken || store.mode() !== 'b2b') return;
          this.setData({ bizSteps: steps.map((s) => ({ ...s, done: true, active: false })), bizProgress: 100, bizBusy: false, bizAnalyzed: true });
        }, 700);
      }, i * 700);
    });
  },
  onBizScenario() {
    if (store.mode() !== 'b2b') return;
    this.onSimulate();
  },
  onBizFunding() {
    if (store.mode() !== 'b2b') return;
    my.navigateTo({ url: '/concierge/pages/business/index?tab=finance' });
  },
  onFraudScenario() {
    if (store.mode() !== 'b2c') return;
    this.sim.scam = true;
    this.refresh(false);
    this.onSimulate();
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
    if ((id === 'receipt' || id === 'arrival') && this.sim[id]) this.sim.scam = false;
    this.refresh(false);
  },
  onReset() {
    const pid = store.personaId();
    store.reset();
    resetRemote(pid)
      .then((ok) => {
        if (ok) this.refresh(false);
      })
      .catch((e) => console.error('[home] backend reset', e));
    Object.keys(bannered).forEach((id) => delete bannered[id]);
    this.banQ = [];
    clearTimeout(this.banTimer);
    this.sim = { receipt: true, arrival: false, expected: false };
    this.shown = 0;
    this.refresh(false);
    this.pull();
    snackbar.showSuccess('Демо сброшено: баланс и история как в начале');
  },

  // Все банковские сценарии используют локальные синтетические данные.
  pull() {
    this.setData({ dataSrc: 'demo' });
    this.pullPushes();
  },
  // Считает локальный профиль и уведомления из синтетической ленты.
  pullPushes(event?: import('../../core/engine').PaymentEvent) {
    const pid = store.personaId();
    const all = refreshLocalNotifications(pid, event);
    const prefs = store.prefs();
    const unread = prefs.consent && prefs.hintsOn ? all.filter((p) => !p.readAt) : [];
    const top = unread.slice().sort((a, b) => b.priority - a.priority)[0];
    this.setData({ pushUnread: unread.length, pushTop: top ? { id: top.id, title: top.title, cta: top.cta } : null });
    this.syncCap();
    this.queueBanners(unread);
  },
  // Доли трат по категориям за 90 дней — из профиля бэкенда, а не из 3 последних операций.
  applyProfile() {
    const pr = this.profile;
    if (!pr || this.profileFor !== store.personaId()) return;
    const tones = ['blue', 'green', 'yellow', 'coral'];
    const segs = pr.categories.slice(0, 4).map((c, i) => ({ id: c.category, w: Math.max(1, Math.round(c.share * 10)), tone: tones[i] }));
    const patch: Record<string, unknown> = { segs, cashbackText: plain(estimatedMonthlyCashback(pr)) };
    if (this.data.island === 'idle') patch.insight = this.profileInsight();
    this.setData(patch);
  },
  profileInsight(): string {
    const pr = this.profile;
    if (!pr || this.profileFor !== store.personaId() || !pr.categories.length) return '';
    const top = pr.categories[0];
    return top.label + ' — ' + Math.round(top.share * 100) + '% трат · ~' + plain(pr.avgDaySpend) + '/день';
  },
  // Новые уведомления — баннерами по очереди: сначала по операции, потом по тратам.
  queueBanners(unread: LocalNotification[]) {
    const fresh = unread
      .filter((p) => !bannered[p.id])
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : b.priority - a.priority))
      .slice(0, 4);
    if (!fresh.length) return;
    fresh.forEach((p) => {
      bannered[p.id] = true;
    });
    this.banQ = this.banQ.concat(fresh).sort((a, b) => (a.kind === 'transaction' ? 0 : 1) - (b.kind === 'transaction' ? 0 : 1));
    if (!this.data.banner) this.nextBanner();
  },
  nextBanner() {
    clearTimeout(this.banTimer);
    const p = this.banQ.shift();
    if (!p) {
      this.setData({ banner: null, bannerOn: false });
      return;
    }
    this.setData({ banner: { id: p.id, title: p.title, body: p.body, target: p.target, icon: BANNER_ICON[p.rule] || 'bell' }, bannerOn: false });
    this.banTimer = setTimeout(() => {
      this.setData({ bannerOn: true });
      this.banTimer = setTimeout(() => this.hideBanner(), BANNER_MS);
    }, 60);
  },
  hideBanner() {
    clearTimeout(this.banTimer);
    this.setData({ bannerOn: false });
    this.banTimer = setTimeout(() => this.nextBanner(), 450);
  },
  onBanner() {
    const b = this.data.banner;
    if (!b) return;
    clearTimeout(this.banTimer);
    this.banQ = [];
    this.setData({ banner: null, bannerOn: false });
    store.markNotification(b.id, 'open');
    const url = localNotificationUrl(b.target);
    if (url) my.navigateTo({ url });
    else this.onInbox();
  },
  // Смахнуть вверх — скрыть, как на iPhone.
  onBanStart(e: any) {
    this.banY = e.touches && e.touches[0] ? e.touches[0].clientY : 0;
  },
  onBanEnd(e: any) {
    const y = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : this.banY;
    if (this.banY - y > 24) this.hideBanner();
  },
  onInbox() {
    this.go('/concierge/pages/inbox/index');
  },
  onSimulate() {
    if (this.data.island === 'busy') return;
    if (store.mode() === 'b2c' && this.sim.scam) {
      this.runFraud();
      return;
    }
    if (this.data.fired) {
      snackbar.showSuccess('Этот платёж уже проведён — «Демо ▾» → «Сброс»');
      return;
    }
    const mode = store.mode();
    const p = personaById(store.personaId(mode));
    const s = simTitle(p);
    const eventKey = p.id + ':' + this.togglesKey();
    const opId = 'op-' + Date.now().toString(36);
    const event = buildEvent(p, opId, store.balance(p.id) + s.amount, this.sim);
    const ok = store.applyPayment(p.id, eventKey, { id: opId, title: s.title, subtitle: s.subtitle, amount: -s.amount, icon: s.title.charAt(0), mcc: event.mcc, at: new Date().toISOString(), accountId: 'main' });
    if (!ok) return;
    this.eventKey = eventKey;
    this.refines = [];
    this.refresh(true);

    this.pullPushes(event);
    const token = ++this.token;
    const started = Date.now();
    this.momentId = '';

    // M-03: остров «думает» и показывает шаги конвейера по мере готовности.
    this.capFlash = false;
    this.setData({ island: 'busy', islandTitle: 'Смотрю операцию…', islandSub: s.title + ' · −' + plain(s.amount), liveSteps: [], card: null, result: null });
    this.syncCap();
    // Решение принимает бэкенд (суммы — из его счёта, каталога и календаря). Нет сети — тот же конвейер на телефоне.
    const local = (note: string) => {
      this.setData({ decisionSrc: 'demo', decisionNote: note });
      this.play(runPipeline(event, store.prefs()), token, started, p.name);
    };
    if (!isOnline()) {
      local('Без бэкенда — демо-конвейер на телефоне');
      return;
    }
    createMoment(p.id, event)
      .then((m) => {
        if (token !== this.token) return; // режим сменили — запоздалый ответ не показываем
        if (!m) {
          local('Бэкенд не ответил — демо-конвейер на телефоне');
          return;
        }
        this.momentId = m.id;
        this.skippedN = (m.decision.considered || []).filter((c) => c.status === 'skip').length;
        this.setData({ decisionSrc: 'backend', decisionNote: '', version: m.version });
        sync(p.id).then(() => this.refresh(true)).catch((e) => console.error('[home] sync', e));
        this.play(toOutcome(m, event), token, started, p.name);
      })
      .catch((e) => {
        console.error('[home] moment', e);
        if (token === this.token) local('Бэкенд не ответил — демо-конвейер на телефоне');
      });
  },
  /** Анимация шагов конвейера и карточка — одинаково для решения бэкенда и демо. */
  play(outcome: Outcome, token: number, started: number, personaName: string) {
    if (token !== this.token) return;
    this.outcome = outcome;
    outcome.steps.forEach((st, i) => {
      this.later(() => {
        if (token !== this.token) return;
        const list = this.data.liveSteps.map((x) => ({ ...x, done: true }));
        list.push({ id: st.id, title: st.title, detail: st.detail, done: false });
        this.setData({ liveSteps: list });
        this.syncCap();
      }, 250 + i * 420);
    });
    this.later(() => {
      if (token !== this.token) return; // режим сменили — ответ устарел
      this.present(outcome, personaName, Date.now() - started);
    }, 250 + outcome.steps.length * 420 + 200);
  },

  // S-05 · антифрод срабатывает сам: перевод → скоринг → удержание → экран проверки.
  // Деньги не списываются, пока клиент не ответит (списание — на экране guard).
  async runFraud() {
    const local = fraudCheck(scamTransfer('self'));
    local.source = 'demo';
    this.setData({ island: 'busy', islandTitle: 'Проверяю перевод…', islandSub: 'риск-сервис', liveSteps: [] });
    this.syncCap();
    // Решение об удержании — от риск-сервиса бэкенда; недоступен — симулятор телефона (demo).
    const asked = this.token;
    const remote = await riskCheck(store.personaId('b2c'), local.event).catch(() => null);
    if (asked !== this.token) return;
    const hint = (id: string, w: number) => {
      const l = local.signals.filter((x) => x.id === id)[0];
      return (l ? l.hint + ' · ' : '') + 'риск-сервис +' + w;
    };
    const fc: FraudCase = remote
      ? {
          ...local,
          score: remote.score,
          status: remote.status === 'ON_HOLD' ? 'held' : remote.status === 'STEP_UP' ? 'confirm' : 'allow',
          code: remote.status,
          signals: remote.signals.map((x) => ({ id: x.id, w: x.weight, title: x.title, hint: hint(x.id, x.weight) })),
          caseId: remote.case_id,
          source: 'live'
        }
      : local;
    store.setFraud(fc);
    const token = ++this.token;
    this.closeSheet();
    const steps = [
      { id: 'event', title: 'Событие', detail: 'Перевод ' + plain(fc.event.amount) + ' · ' + fc.event.channel },
      { id: 'score', title: 'Риск-скоринг', detail: fc.signals.map((x) => x.title).join(' · ') },
      { id: 'hold', title: fc.status === 'held' ? 'Удержание' : 'Пропущено', detail: 'Риск ' + fc.score + ' из 100 · порог 60' }
    ];
    this.capFlash = false;
    this.setData({ island: 'busy', islandTitle: 'Проверяю перевод…', islandSub: fc.event.payee + ' · −' + plain(fc.event.amount), liveSteps: [], card: null, result: null, chips: [] });
    this.syncCap();
    steps.forEach((st, i) => {
      this.later(() => {
        if (token !== this.token) return;
        const list = this.data.liveSteps.map((x) => ({ ...x, done: true }));
        list.push({ id: st.id, title: st.title, detail: st.detail, done: false });
        this.setData({ liveSteps: list });
        this.syncCap();
      }, 250 + i * 450);
    });
    this.later(() => {
      if (token !== this.token) return;
      if (fc.status !== 'held') {
        this.idle();
        snackbar.showSuccess('Перевод проверен: риск ' + fc.score + ', всё в порядке');
        return;
      }
      this.setData({ island: 'alert', liveSteps: [], islandTitle: 'Операция на удержании', islandSub: 'Риск ' + fc.score + ' · деньги не ушли', momentTile: 'Перевод на удержании' });
      this.syncCap();
      // Экран проверки открывается сам — без кнопки «Антифрод».
      this.later(() => {
        if (token === this.token) this.go('/concierge/pages/guard/index');
      }, 1100);
    }, 250 + steps.length * 450 + 150);
  },

  present(o: Outcome, personaName: string, uiMs: number) {
    const d = o.decision;
    const lang = store.lang();
    const facts = d.facts.map((f, i) => ({ id: i, label: trText(f.label, lang), value: trText(f.value, lang), ok: f.ok, sourceText: trSource(SOURCE_LABEL[f.source], lang) }));
    const ok = d.facts.filter((f) => f.ok);
    this.setData({
      factsOk: ok.length,
      factsAll: d.facts.length,
      decisionMs: Math.max(1, o.ms),
      matchText: Math.round((ok.length / Math.max(1, d.facts.length)) * 100) + '%',
      chips: ok.map((f, i) => ({ id: i, text: chipText(f.label, f.value) }))
    });
    this.saveRun(o, personaName, d.kind === 'show' ? 'Показана карточка' : 'Промолчал: ' + d.reason, uiMs);

    if (d.kind === 'skip') {
      store.count('skipped');
      store.addHistory({ mode: store.mode(), kind: 'skipped', title: 'Промолчал', lines: [d.reason], amount: 0 });
      this.setData({ island: 'silent', islandTitle: t('silent', store.lang()), islandSub: trText(d.reason, lang), liveSteps: [], facts });
      this.flashCap();
      return;
    }
    store.markShown();
    this.shownAt = Date.now();
    this.services = o.services;
    this.selected = o.selected.slice();
    if (d.category === 'travel') {
      const r = this.outcome && this.outcome.decision.facts.filter((f) => f.label === 'Маршрут')[0];
      this.setData({ card: { kind: 'travel', reason: trText(d.reason, lang), city: r ? r.value.split(', ').pop() : '' }, version: 1, facts, hints: HINTS_TRAVEL, refineNote: '' });
      this.renderServices(false);
    } else {
      const f = o.forecast as Forecast;
      const pr = personaById(store.personaId()).payroll;
      const inDays = pr ? pr.inDays : 5;
      this.setData({
        card: {
          kind: 'cashgap',
          reason: trText(d.reason, lang),
          deficitText: plain(f.deficit),
          payrollText: plain(f.payroll),
          inDays,
          dateText: dayMonth(addDays(new Date(), inDays)),
          balanceText: plain(f.balance),
          afterText: signed(f.after),
          expectedText: plain(personaById(store.personaId()).expected || 0),
          expectedAdded: f.expected > 0,
          covered: false
        },
        facts,
        bars: this.barsOf(f)
      });
      this.selected = [];
    }
    const c = this.data.card as CardVM;
    if (lang === 'kk') {
      // M-11: заголовки и вопрос карточки обоих сценариев на казахском.
      const kk = c.kind === 'travel'
        ? { momentTile: 'Сапар: ' + (c.city || ''), momentTitle: (c.city || '') + ' рейсі', momentText: (c.city || '') + ' рейсін көріп тұрмын.',
            sheetQuestion: (c.city || '') + ' сапары. ' + this.services.map((x) => trText(x.title, lang)).join(', ') + ' рәсімдейміз бе?', insight: 'Шетелге сапарға дайындық' }
        : { momentTile: 'Жалақыға жетпейді', momentTitle: 'Кассалық олқылық', momentText: c.inDays + ' күннен кейін жалақы ' + c.payrollText + ', шотта ' + c.deficitText + ' жетпейді.',
            sheetQuestion: c.dateText + ' жалақыға ' + c.deficitText + ' жетпейді. Алдын ала еске салайық па?', insight: c.inDays + ' күннен кейін кассалық олқылық' };
      this.setData(kk);
    } else if (c.kind === 'travel') {
      const names = this.services.map((x) => x.title.toLowerCase());
      const city = c.city || 'поездку';
      this.setData({
        momentTile: 'Поездка: ' + (c.city || ''),
        momentTitle: 'Рейс в ' + city,
        momentText: 'Вижу рейс в ' + city + '.',
        sheetQuestion: 'Вижу перелёт в ' + city + '. Оформить ' + names.join(', ') + '?',
        insight: 'Подготовка к международной поездке'
      });
    } else {
      this.setData({
        momentTile: 'Не хватит на зарплату',
        momentTitle: 'Кассовый разрыв',
        momentText: 'Через ' + c.inDays + ' дн. зарплата ' + c.payrollText + ', на счёте не хватит ' + c.deficitText + '.',
        sheetQuestion: 'Не хватит ' + c.deficitText + ' на зарплату ' + c.dateText + '. Напомнить заранее?',
        insight: 'Кассовый разрыв через ' + c.inDays + ' дн.'
      });
    }
    // Капсула раскрывается в конкретный результат; карточку открывает тап клиента.
    this.setData({ island: 'ready', liveSteps: [], islandSub: this.readySub() });
    this.setIslandText();
    this.syncCap();
  },

  readySub(): string {
    const c = this.data.card;
    if (!c) return '';
    if (store.lang() === 'kk') return c.kind === 'travel' ? (c.city || 'Сапар') + ' · ' + this.data.factsOk + '/' + this.data.factsAll + ' дерек' : c.deficitText + ' жетпейді';
    return c.kind === 'travel' ? (c.city || 'Поездка') + ' · ' + this.data.factsOk + ' из ' + this.data.factsAll + ' фактов' : 'Не хватит ' + c.deficitText;
  },

  // ── шторка момента ──
  setSheetRef(ref: Sheet) {
    this.sheet = ref;
  },
  openSheet() {
    if (!this.sheet || !this.data.card) return;
    this.sheetShown = true;
    this.sheet.open();
  },
  closeSheet() {
    if (this.sheet && this.sheetShown) this.sheet.close();
    this.sheetShown = false;
  },
  onSheetClose() {
    // Смахнули шторку: карточка не теряется, остров зовёт вернуться.
    this.sheetShown = false;
    if (this.data.card && !this.data.result) this.setData({ islandSub: 'Шторка свёрнута — нажмите, чтобы вернуть' });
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
      source: this.momentId ? 'live' : 'demo',
      runId: this.momentId || undefined
    });
  },

  renderServices(bump: boolean) {
    const sum = total(this.services, this.selected);
    const from = this.data.total;
    this.setData({
      services: this.services.map((s) => ({ id: s.id, title: trText(s.title, store.lang()), note: trText(s.note, store.lang()), priceText: plain(s.price), checked: this.selected.indexOf(s.id) >= 0, optional: !!s.optional })),
      total: sum,
      totalText: bump ? plain(from) : plain(sum),
      totalBump: bump
    });
    if (bump) {
      // Итог досчитывается за ~400 мс (ease-out), последний кадр — точное число.
      const frames = 10;
      for (let i = 1; i <= frames; i++) {
        const k = 1 - Math.pow(1 - i / frames, 3);
        const v = i === frames ? sum : Math.round(from + (sum - from) * k);
        this.later(() => this.setData({ totalText: plain(v) }), i * 40);
      }
      this.later(() => {
        this.setData({ totalBump: false });
        this.syncCap();
      }, 450);
    } else this.syncCap();
    this.saveDraft();
    const run = store.run();
    if (run) {
      run.total = sum;
      run.version = this.data.version;
    }
  },

  // Тап по капсуле: предложение → карточка, удержание → проверка, промолчал → почему, покой → помощник.
  onIsland() {
    if (this.navLock) return;
    const c = this.data.capState;
    if (c === 'alert') this.go('/concierge/pages/guard/index');
    else if (c === 'ready') this.openSheet();
    else if (c === 'flash' && this.data.island === 'silent') this.onXray();
    else if (c !== 'live') this.onChat();
  },
  // Капсула консьержа в верхней панели — производное от состояния острова.
  // flash: «промолчал»/«готово» видны 2,5 с, затем знак спокойно возвращается в покой.
  syncCap() {
    const d = this.data;
    const i = d.island;
    const prefs = store.prefs();
    let capState = 'rest';
    let capTitle = 'AI-консьерж';
    let capSub = !prefs.consent ? 'нужно согласие' : prefs.hintsOn ? '' : 'подсказки выключены';
    if (i === 'busy') {
      const last = d.liveSteps.length ? d.liveSteps[d.liveSteps.length - 1].title : '';
      capState = 'live';
      capTitle = d.islandTitle || 'Смотрю операцию…';
      capSub = last || d.islandSub;
    } else if (i === 'ready' && d.card) {
      const c = d.card as CardVM;
      capState = 'ready';
      capTitle = c.kind === 'travel' ? (c.city ? 'К поездке в ' + c.city : 'К поездке') : 'Не хватит на зарплату';
      capSub = c.kind === 'travel' ? d.totalText + ' · ' + d.factsOk + ' из ' + d.factsAll + ' фактов' : 'дефицит ' + c.deficitText;
    } else if (i === 'alert') {
      capState = 'alert';
      capTitle = 'Перевод на удержании';
      capSub = 'деньги не ушли · проверьте';
    } else if ((i === 'silent' || i === 'done') && this.capFlash) {
      capState = 'flash';
      capTitle = i === 'silent' ? 'Без подсказки' : 'Готово';
      capSub = i === 'silent' ? 'фактов мало — промолчал' : (d.result ? d.result.title : '');
    }
    if (capState !== d.capState || capTitle !== d.capTitle || capSub !== d.capSub) this.setData({ capState, capTitle, capSub });
  },
  flashCap() {
    this.capFlash = true;
    this.syncCap();
    const token = this.token;
    this.later(() => {
      if (token !== this.token) return;
      this.capFlash = false;
      this.syncCap();
    }, 2500);
  },
  // Ведущему: долгое нажатие на строку статуса — демо-платёж (кнопка есть и в пульте внизу).
  onIslandLong() {
    if (this.data.capState === 'rest') this.onSimulate();
  },

  // ── M-04 выбор ──
  onToggleService(e: any) {
    const id = e.currentTarget.dataset.id;
    this.selected = this.selected.indexOf(id) >= 0 ? this.selected.filter((x) => x !== id) : this.selected.concat([id]);
    this.setData({ version: this.data.version + 1 });
    this.renderServices(true);
    if (this.momentId) {
      // Ручной выбор тоже фиксирует бэкенд: подтверждение привязано к его версии пакета.
      const mid = this.momentId;
      const token = this.token;
      selectMoment(store.personaId(), mid, this.selected, this.data.version - 1)
        .then((m) => {
          if (token !== this.token || mid !== this.momentId) return;
          if (m) this.applyMoment(m);
          else this.detach('Бэкенд не ответил — дальше демо на телефоне');
        })
        .catch((e) => console.error('[home] select', e));
    }
  },
  /** Черновик поездки для чата: тот же выбор, цены и версия, что в карточке. */
  saveDraft() {
    const c = this.data.card as CardVM | null;
    const e = this.outcome ? this.outcome.event : null;
    if (!c || c.kind !== 'travel' || !e || !e.receipt) return;
    const r = e.receipt;
    store.setTripDraft({
      personaId: store.personaId(), momentId: this.momentId, route: r.from + ' → ' + r.to, city: r.city, passengers: r.passengers,
      merchant: e.merchant, mcc: e.mcc, amount: e.amount, services: this.services.slice(), selected: this.selected.slice(),
      version: this.data.version, status: 'shown', skipped: this.skippedN
    });
  },
  /** Вернулись из чата: выбор, изменённый там, — на карточке (бэкенд уже его зафиксировал). */
  pullDraft() {
    const c = this.data.card as CardVM | null;
    const d = store.tripDraft(store.personaId());
    if (!c || c.kind !== 'travel' || !d || d.momentId !== this.momentId || d.status !== 'shown') return;
    if (d.selected.join(',') === this.selected.join(',') && d.version === this.data.version) return;
    this.selected = d.selected.slice();
    this.setData({ version: d.version });
    this.renderServices(true);
  },
  /** Состав и версия пакета — как на бэкенде. */
  applyMoment(m: MomentDTO) {
    this.selected = m.selected.slice();
    this.setData({ version: m.version });
    this.renderServices(false);
  },
  /** Бэкенд пропал посреди сценария: пакет остаётся на экране, дальше считает телефон. */
  detach(note: string) {
    this.momentId = '';
    this.setData({ decisionSrc: 'demo', decisionNote: note });
    const run = store.run();
    if (run) {
      run.source = 'demo';
      run.runId = undefined;
    }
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
    if (this.data.listening) {
      device.stopRecording();
      return;
    }
    this.setData({ listening: true });
    captureVoice().then((text) => {
      this.setData({ draft: text, listening: false });
    }).catch((error) => {
      this.setData({ listening: false });
      if (!isCancelled(error)) snackbar.showSuccess(error instanceof Error ? error.message : 'Не удалось распознать голос. Попробуйте ещё раз.');
    });
  },
  async onRefine() {
    const text = (this.data.draft || '').trim();
    if (!text || this.data.refining) return;
    const token = this.token;
    this.setData({ refining: true, refineNote: '' });
    if (this.momentId) {
      // G-04: фразу разбирает модель на бэкенде, бэкенд проверяет id услуг и считает итог.
      const remote = await refineMoment(store.personaId(), this.momentId, text, this.data.version);
      if (token !== this.token) return;
      if (remote && 'error' in remote) {
        this.setData({ refining: false, refineNote: trText(remote.error, store.lang()), refineAsk: true, refineSource: 'rules', refineWhy: '' });
        return;
      }
      if (remote) {
        const ok = remote as RefineOut;
        const src = ok.source === 'live' ? 'live' : 'rules';
        if (ok.action === 'clarify') {
          this.setData({ refining: false, refineNote: trText(ok.question, store.lang()), refineAsk: true, refineSource: src, refineWhy: ok.why });
          this.refines.push({ text, result: 'вопрос: ' + ok.question, source: src });
        } else {
          this.selected = ok.moment.selected.slice();
          this.setData({ refining: false, refineNote: trText(ok.note + ' · итог ' + plain(ok.moment.total), store.lang()), refineAsk: false, refineSource: src, refineWhy: ok.why, draft: '', version: ok.moment.version });
          this.refines.push({ text, result: ok.note, source: src });
          this.renderServices(true);
        }
        const rr = store.run();
        if (rr) rr.refines = this.refines.slice();
        return;
      }
      this.detach('Бэкенд не ответил — уточнение правилами на телефоне');
    }
    const res = await refineSmart(text, this.services, this.selected, false);
    if (token !== this.token) return;
    const r = res.r;
    if (r.kind === 'clarify') {
      this.setData({ refining: false, refineNote: trText(r.question, store.lang()), refineAsk: true, refineSource: res.source, refineWhy: res.note || '' });
      this.refines.push({ text, result: 'вопрос: ' + r.question, source: res.source });
    } else {
      this.selected = r.selected;
      this.setData({ refining: false, refineNote: trText(r.note + ' · итог ' + plain(total(this.services, r.selected)), store.lang()), refineAsk: false, refineSource: res.source, refineWhy: res.note || '', draft: '', version: this.data.version + 1 });
      this.refines.push({ text, result: r.note, source: res.source });
      this.renderServices(true);
    }
    const run = store.run();
    if (run) run.refines = this.refines.slice();
  },

  // ── S-03 · ожидаемое поступление до выплаты ──
  async onExpected() {
    const card = this.data.card;
    if (!card || card.kind !== 'cashgap' || card.expectedAdded || this.data.paying) return;
    const amount = personaById(store.personaId()).expected || 0;
    if (!amount) return;
    const token = this.token;
    let f: Forecast | null = null;
    let decisionKind = 'show';
    if (this.momentId) {
      const m = await expectedMoment(store.personaId(), this.momentId, amount);
      if (token !== this.token) return;
      if (m && m.forecast) {
        f = m.forecast;
        decisionKind = m.decision.kind;
        this.setData({ version: m.version });
      } else this.detach('Бэкенд не ответил — прогноз на телефоне');
    }
    if (!f) {
      const o = this.outcome;
      const base = o && o.forecast ? o.forecast : null;
      if (!base) return;
      f = liquidityForecast(base.balance, base.payroll, amount);
      decisionKind = f.deficit > 0 ? 'show' : 'skip';
    }
    const covered = decisionKind !== 'show';
    this.setData({
      card: { ...card, expectedAdded: true, covered, afterText: signed(f.after), deficitText: plain(f.deficit) },
      bars: this.barsOf(f),
      sheetQuestion: covered ? 'С поступлением ' + plain(amount) + ' прогноз после зарплаты ' + signed(f.after) + '. Предупреждения нет.' : 'Даже с поступлением не хватит ' + plain(f.deficit) + '.',
      momentTile: covered ? 'Зарплата покрыта' : 'Не хватит на зарплату',
      islandSub: covered ? 'Прогноз ' + signed(f.after) + ' · предупреждения нет' : 'Не хватит ' + plain(f.deficit)
    });
    const run = store.run();
    if (run) run.outcome = covered ? 'Поступление ' + plain(amount) + ' закрывает разрыв: прогноз ' + signed(f.after) : 'С поступлением всё ещё не хватает ' + plain(f.deficit);
    this.syncCap();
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
    let receiptNo = 'BCC-' + Date.now().toString().slice(-6);
    const p = personaById(store.personaId());
    if (this.momentId && card.kind === 'cashgap') {
      const res = await confirmMoment(p.id, this.momentId, this.data.version);
      if (res && !('error' in res)) {
        const r = res.result;
        store.saveDone(key, { title: r.title, lines: r.lines, total: 0, receiptNo: r.code, channel: 'backend' });
        if (!res.repeat) {
          store.count('reminders');
          store.count('accepted');
          store.addHistory({ mode: 'b2b', kind: 'reminder', title: 'Напоминание о зарплате', lines: r.lines, amount: 0 });
        }
        this.finishRun('Создано напоминание ' + r.code);
        this.showResult(r.title, r.lines, 0, r.code, 'backend');
        return;
      }
      if (res && 'error' in res) {
        this.setData({ paying: false, errorOpen: true, errorText: trText(res.error, store.lang()) });
        return;
      }
      this.detach('Бэкенд не ответил — напоминание на телефоне');
    }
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
      this.setData({ paying: false, errorOpen: true, errorText: trText(text, store.lang()) });
      return;
    }
    if (this.momentId) {
      // Списание делает бэкенд: сумма из каталога, версия пакета должна совпасть, повтор — та же квитанция.
      const res = await confirmMoment(p.id, this.momentId, this.data.version);
      if (token !== this.token) return;
      if (res && !('error' in res)) {
        const r = res.result;
        const ch = sandbox ? 'sandbox' : 'backend';
        store.saveDone(key, { title: r.title, lines: r.lines, total: r.total, receiptNo: r.code, channel: ch });
        if (!res.repeat) {
          store.count('accepted');
          store.addHistory({ mode: 'b2c', kind: 'done', title: 'Пакет поездки', lines: r.lines, amount: r.total });
        }
        this.finishRun('Оформлено ' + r.total_text + ' · ' + r.code);
        await sync(p.id).catch(() => false);
        this.refresh(true);
        this.showResult(r.title, r.lines, r.total, r.code, ch);
        return;
      }
      this.setData({ paying: false, errorOpen: true, errorText: trText(res && 'error' in res ? res.error : 'Нет связи с банком. Ничего не списано, можно повторить.', store.lang()) });
      return;
    }
    const lines = this.services.filter((s) => this.selected.indexOf(s.id) >= 0).map((s) => s.title + ' — ' + plain(s.price));
    const channel = sandbox ? 'sandbox' : 'demo';
    if (token !== this.token) return;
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
    const d = store.tripDraft(store.personaId());
    if (d) store.setTripDraft({ ...d, status: 'confirmed' });
    this.closeSheet();
    const lang = store.lang();
    title = trText(title, lang);
    lines = lines.map((x) => trText(x, lang));
    this.setData({ paying: false, card: null, island: 'done', islandTitle: t('done', store.lang()), islandSub: title, result: { title, lines, receiptNo, totalText: sum ? plain(sum) : '0 ₸', channel } });
    this.flashCap();
  },
  onErrorClose() {
    this.setData({ errorOpen: false });
  },
  onCloseResult() {
    this.idle();
  },

  // ── M-08 ──
  onLater() {
    if (this.momentId) cancelMoment(store.personaId(), this.momentId).catch(() => false);
    store.addHistory({ mode: store.mode(), kind: 'hidden', title: 'Отложено', lines: [this.data.card ? this.data.card.reason : ''], amount: 0 });
    this.idle();
  },
  onHideCard() {
    if (this.momentId) cancelMoment(store.personaId(), this.momentId).catch(() => false);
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
    this.pullPushes();
    if (this.pendingMomentRun) {
      this.pendingMomentRun = false;
      this.later(() => this.onMomentTile(), 120);
    }
  },
  onConsentNo() {
    this.pendingMomentRun = false;
    store.setConsent(false);
    this.setData({ consentOpen: false });
    this.idle();
  },

  // ── навигация ──
  // Один переход за раз: двойной тап или тап по вложенным элементам не открывает экран дважды.
  navLock: false,
  onbPending: false,
  go(url: string) {
    if (this.navLock) return;
    this.navLock = true;
    my.navigateTo({ url, complete: () => setTimeout(() => (this.navLock = false), 600) });
  },
  onXray() {
    this.go('/concierge/pages/xray/index');
  },
  onSettings() {
    this.go('/concierge/pages/settings/index');
  },
  onChat() {
    this.go('/concierge/pages/chat/index');
  },
  onChatFab() {
    // If the AI moment is visible, continue in chat with that trip as context.
    if (this.data.card) this.onAskChat();
    else this.onChat();
  },
  onAskChat() {
    // Шторка → чат с вопросом о текущем предложении.
    const c = this.data.card;
    this.closeSheet();
    if (c && c.kind === 'travel') {
      // Чат сразу в контексте поездки: город, состав и итог пакета.
      const items = this.services.filter((x) => this.selected.indexOf(x.id) >= 0).map((x) => x.title).join(', ');
      this.saveDraft();
      this.go('/concierge/pages/chat/index?ctx=trip&city=' + encodeURIComponent(c.city || '') + '&total=' + encodeURIComponent(this.data.totalText) + '&items=' + encodeURIComponent(items) + '&mid=' + encodeURIComponent(this.momentId));
      return;
    }
    this.go('/concierge/pages/chat/index?q=' + encodeURIComponent('Как закрыть кассовый разрыв?') + (this.momentId ? '&mid=' + encodeURIComponent(this.momentId) : ''));
  },
  onMomentTile() {
    if (this.data.card) this.openSheet();
    else if (this.data.island === 'busy') snackbar.showSuccess('AI уже разбирает операцию');
    else {
      const prefs = store.prefs();
      if (!prefs.consent) {
        this.pendingMomentRun = true;
        this.setData({ consentOpen: true });
        return;
      }
      if (!prefs.hintsOn) {
        snackbar.showSuccess('Подсказки выключены. Включите их в настройках');
        this.go('/concierge/pages/settings/index');
        return;
      }
      if (this.data.fired) {
        snackbar.showSuccess('Демо уже пройдено. Нажмите «Сброс» в панели демо, чтобы повторить');
        return;
      }
      // История авиабилетов и квитанция поездки — синтетические данные для демо.
      // Плитка запускает тот же конвейер, что и «Провести операцию» в демо-панели.
      this.sim.receipt = true;
      this.sim.arrival = false;
      this.sim.scam = false;
      this.refresh(false);
      this.onSimulate();
    }
  },
  onPromo(e: any) {
    const p = PROMOS.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    // Просмотренная сторис гасит цветное кольцо до перезапуска, как в мессенджерах.
    if (p && !this.data.promos.some((x: any) => x.id === p.id && x.seen)) this.setData({ promos: this.data.promos.map((x: any) => (x.id === p.id ? Object.assign({}, x, { seen: true }) : x)) });
    if (p && p.id === 'recap') {
      this.openRecap();
      return;
    }
    if (p && p.id === 'moment') {
      this.onMomentTile();
      return;
    }
    if (p && p.id === 'cashback') {
      my.navigateTo({ url: '/concierge/pages/services/index' });
      return;
    }
    if (p && p.url) my.navigateTo({ url: p.url });
    else if (p && p.id === 'premium') this.go('/concierge/pages/chat/index?q=' + encodeURIComponent('Подбери страховку для поездки и расскажи про премиальную карту'));
    else if (p && p.id === 'cards') this.go('/concierge/pages/chat/index?q=' + encodeURIComponent('Покажи мои карты и подбери подходящую'));
  },
  setRecapSheetRef(ref: Sheet) {
    this.recapSheet = ref;
  },
  openRecap() {
    const pid = store.personaId();
    const persona = personaById(pid);
    const profile = profileFromOperations(store.feed(pid));
    const top = profile.categories[0];
    const metrics = store.metrics();
    const cashback = estimatedMonthlyCashback(profile);
    const ops = profile.opsCount;
    const pages: RecapPage[] = [
      {
        id: 'overview', icon: 'chartgraph', tone: 'emerald',
        kicker: 'Последние 90 дней', title: persona.name + ', вот ваш квартал',
        value: plainCount(ops), unit: plural(ops, 'покупка', 'покупки', 'покупок'),
        body: 'Я прошёлся по ленте операций и собрал главное о ваших деньгах.',
        foot: 'Синтетические данные демо-персоны',
        stats: [
          { id: 'spend', label: 'потрачено', value: plain(profile.spendTotal) },
          { id: 'income', label: 'поступило', value: plain(profile.incomeTotal) },
          { id: 'day', label: 'в среднем в день', value: plain(profile.avgDaySpend) }
        ],
        bars: []
      },
      {
        id: 'habit', icon: 'wallet', tone: 'deep',
        kicker: 'Главная привычка', title: top ? top.label : 'Пока мало данных',
        value: top ? String(Math.round(top.share * 100)) : '—', unit: top ? '% расходов' : '',
        body: top ? plain(top.total) + ' за ' + top.count + ' ' + plural(top.count, 'покупку', 'покупки', 'покупок') + ' — больше, чем на что-либо ещё.' : 'Проведите пару платежей в демо-пульте — появится паттерн.',
        foot: 'Доля от всех расходов за 90 дней',
        stats: [],
        bars: profile.categories.slice(0, 3).map((c, i) => ({
          id: c.category, label: c.label, pct: Math.round(c.share * 100) + '%',
          width: Math.max(4, Math.round(c.share * 100)), top: i === 0
        }))
      },
      {
        id: 'concierge', icon: 'chat', tone: 'emerald',
        kicker: 'Консьерж в деле', title: 'Подсказывал только по фактам',
        value: plainCount(metrics.shown), unit: plural(metrics.shown, 'подсказка', 'подсказки', 'подсказок'),
        body: 'Если фактов не хватало, консьерж молчал, а не отвлекал.',
        foot: 'Счётчики хранятся только на этом устройстве',
        stats: [
          { id: 'accepted', label: 'принято', value: plainCount(metrics.accepted) },
          { id: 'hidden', label: 'скрыто', value: plainCount(metrics.hidden) },
          { id: 'skipped', label: 'промолчал', value: plainCount(metrics.skipped) }
        ],
        bars: []
      },
      {
        id: 'cashback', icon: 'cashback', tone: 'soft',
        kicker: 'Можно вернуть', title: 'Кешбэк с ваших трат',
        value: '≈ ' + plain(cashback), unit: 'в месяц',
        body: 'Столько вернулось бы с вашими категориями при ставке 1,5%. Спросите AI, как получить больше.',
        foot: 'Оценка, не оферта и не тариф банка',
        stats: [],
        bars: []
      }
    ];
    let winH = 800;
    try {
      winH = my.getSystemInfoSync().windowHeight || 800;
    } catch (e) {
      /* оставляем 800 */
    }
    this.recapPages = pages;
    this.setData({ recapH: Math.min(680, Math.max(560, Math.round(winH * 0.86))), recapPages: pages, recapOpen: true });
    this.setRecapPage(0);
    if (this.recapSheet) this.recapSheet.open();
  },
  setRecapPage(index: number) {
    const last = this.recapPages.length - 1;
    const page = Math.max(0, Math.min(last, index));
    const paused = page === last;
    clearTimeout(this.recapTimer);
    // recapCur — массив из одного слайда с ключом id: смена слайда пересоздаёт узел, CSS-анимации входа играют заново.
    this.setData({
      recapPage: page, recapPaused: paused, recapCur: [this.recapPages[page]],
      recapProgress: this.recapPages.map((_p, i) => ({ id: i, active: i === page, done: i < page }))
    });
    if (!paused) this.recapTimer = setTimeout(() => this.setRecapPage(page + 1), RECAP_SLIDE_MS);
  },
  onRecapNext() {
    if (this.data.recapPage >= this.recapPages.length - 1) this.closeRecap();
    else this.setRecapPage(this.data.recapPage + 1);
  },
  onRecapPrev() {
    this.setRecapPage(this.data.recapPage - 1);
  },
  /** Тап по карточке листает вперёд, как в сторис. */
  onRecapTap() {
    if (this.data.recapPage < this.recapPages.length - 1) this.setRecapPage(this.data.recapPage + 1);
  },
  closeRecap() {
    if (this.recapSheet) this.recapSheet.close();
    else this.onRecapClosed();
  },
  onRecapClosed() {
    clearTimeout(this.recapTimer);
    this.setData({ recapOpen: false, recapCur: [] });
  },
  onRecapChat() {
    this.closeRecap();
    this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent('Составь мой финансовый план на ' + new Date().getFullYear() + ' год по моим расходам'));
  },
  onQuick(e: any) {
    const id = e.currentTarget.dataset.id;
    if (id === 'ai') this.onChat();
    else if (id === 'transfer') this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent('Переведи '));
    else if (id === 'family') this.go('/concierge/pages/family/index');
    else if (id === 'receipt') this.go('/concierge/pages/receipt/index');
    else if (id === 'fraud') this.go('/concierge/pages/guard/index');
    else if (id === 'xray') this.onXray();
    else this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent('Оплати коммуналку по QR'));
  },
  // Ведущему: светлая тема сохранена, переключается здесь (page-layout перекрасится сам).
  // Смена темы сразу: страница, таб-бар, шторка и кнопки перекрашиваются в одном setData.
  onTheme() {
    toggleTheme();
    this.setData({ th: themeCls(), themeSpin: true });
    this.later(() => this.setData({ themeSpin: false }), 550);
  },
  onOnboarding() {
    this.go('/concierge/pages/onboarding/index');
  },
  /**
   * Онбординг не пройден — открыть его. Зовётся из onShow: так он появляется и при первом запуске,
   * и после «Сбросить всё» в настройках (главная уже открыта, onLoad/onReady не повторяются).
   * Из onLoad стартовой страницы mPaaS переход молча отклоняет — поэтому пауза и до трёх повторов.
   */
  openFirstOnboarding(attempt: number) {
    if (attempt === 0) {
      if (this.onbPending) return;
      this.onbPending = true;
    }
    this.later(() => {
      if (store.onboarded()) {
        this.onbPending = false;
        return;
      }
      my.navigateTo({
        url: '/concierge/pages/onboarding/index',
        success: () => (this.onbPending = false),
        fail: () => {
          if (attempt < 3) this.openFirstOnboarding(attempt + 1);
          else {
            this.onbPending = false;
            if (!store.consentAsked()) this.setData({ consentOpen: true });
          }
        }
      });
    }, 400 + attempt * 500);
  },
  // Счёт/депозит → чат с готовой фразой перевода (помощник разберёт и попросит подтвердить).
  onAccount(e: any) {
    const id = e.currentTarget.dataset.id;
    const acc = store.accounts(store.personaId()).filter((a) => a.id === id)[0];
    if (!acc) return;
    const q = acc.kind === 'deposit' ? 'Пополни ' + acc.name.toLowerCase().replace(/«|»/g, '') + ' на 100 тысяч с карты' : 'Переведи 50 тысяч с карты на текущий счёт';
    this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent(q));
  },
  onMoveChat() {
    this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent('Переведи 100 тысяч с карты на депозит'));
  },
  onCardsToggle() {
    this.setData({ cardsOpen: !this.data.cardsOpen });
  },
  onTab(e: any) {
    const id = e.currentTarget.dataset.id;
    if (id === 'services') this.go('/concierge/pages/services/index');
    else if (id === 'transfers') this.go('/concierge/pages/family/index');
    else if (id === 'history') this.go('/concierge/pages/history/index');
    else if (id === 'payments') this.go('/concierge/pages/chat/index?draft=' + encodeURIComponent('Оплати коммуналку'));
  },
  onHideBalance() {
    this.setData({ hideBalance: !this.data.hideBalance });
  },
  onOpenCard() {
    this.go('/concierge/pages/chat/index?q=' + encodeURIComponent('Подбери карту и покажи мои карты'));
  },
  onHistory() {
    this.go('/concierge/pages/history/index');
  },
  onPult() {
    this.setData({ pultOpen: !this.data.pultOpen });
  },
  onAction(e: any) {
    const id = e.currentTarget.dataset.id;
    if (id === 'concierge') this.go('/concierge/pages/agent/index');
    else if (id === 'transfer') this.go('/concierge/pages/family/index');
    else this.go('/concierge/pages/services/index');
  },
  onTile(e: any) {
    this.go(e.currentTarget.dataset.url);
  },
  onClassic() {
    this.go('/pages/index/index');
  },
  onStarter() {
    this.go('/demo/home/index');
  }
});

// для типов в шаблоне
export type { Decision };
