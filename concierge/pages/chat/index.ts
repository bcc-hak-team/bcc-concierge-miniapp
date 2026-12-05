import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { device, isCancelled } from '@shared/api/device';
import { reply } from '../../core/assistant';
import type { ProductCard, Reply, TripOffer } from '../../core/assistant';
import type { Move } from '../../core/accounts';
import type { PlanStep } from '../../core/agent';
import { personaById } from '../../core/data';
import { store } from '../../core/store';
import { plain } from '../../core/engine';
import { chatData, starters, allQuestions, run, interpret, fallback, serviceTiles, categoryMonthAnswer, recommendationFollowup } from '../../core/chat-flow';
import type { ActionId, Answer, ChatData, ChatState, OpRow, Period, QuickRef, ReportVM, ServiceTile } from '../../core/chat-flow';
import { dealForOption, optionById, payLoan, bookingCode } from '../../core/chat-services';
import type { Deal, ServiceOption } from '../../core/chat-services';
import { themeCls } from '../../core/theme';
import { connect, isOnline, onOnline, chat as remoteChat, action as remoteAction, confirmDraft } from '../../core/backend';
import type { RemoteAnswer } from '../../core/backend';
import type { MomentDTO } from '../../core/moment-api';
import { tripTurn } from '../../core/trip-chat';
import type { Account } from '../../core/accounts';
import { estimatedMonthlyCashback, profileFromOperations, plainCount } from '../../core/analytics';
import { parseStatementCsv } from '../../core/statement';
import { captureVoice } from '../../core/voice';

// I-01 · финансовый ассистент: чат поверх всего приложения.
// Бэкенд доступен — вопросы, кнопки и сделки идут в него (модель или правила
// бэкенда, деньги — только через подтверждение черновика). Недоступен или не
// ответил — тот же ответ считается локально на демо-данных, как раньше.
// Переписка сохраняется отдельно для каждого профиля.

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
  evidence?: string[];
  trip?: TripOffer & { total: number; totalText: string; done: boolean };
  tripDone?: TripDoneVM;
  recap?: RecapVM;
  report?: ReportVM;
  /** Операции периода: первые 4 видны, остальные — под «Подробнее». */
  rows?: OpRow[];
  rowsOpen?: boolean;
  rowsMore?: number;
  /** Следующие шаги: стабильный id действия, подпись только для показа. */
  follow?: QuickVM[];
  /** Варианты на выбор: рейсы, поезда, товары BCC Mall. */
  options?: (ServiceOption & { picked: boolean })[];
  /** Бронь, заказ или платёж: списание только после подтверждения. */
  deal?: Deal & { done: boolean; error: string; code: string };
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
  /** Ждём ответ бэкенда: показываем «…», в историю не сохраняем. */
  pending?: boolean;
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
  /** Момент на бэкенде: чат и карточка правят один черновик. Пусто — демо на телефоне. */
  mid: string;
}

interface TicketVM {
  passenger: string;
  flight: string;
  route: string;
  origin: string;
  destination: string;
  city: string;
  date: string;
  departure: string;
  arrival: string;
  seat: string;
  code: string;
}

interface TripDoneVM {
  city: string;
  route: string;
  totalText: string;
  services: string;
  ticketCount: number;
  ticketsOpen: boolean;
  tickets: TicketVM[];
}

interface QuickVM extends QuickRef {
  key: string;
}

interface SheetItem {
  key: string;
  kind: 'quick' | 'tool' | 'more';
  id: string;
  label: string;
  icon: string;
  period: string;
}

interface RecapVM {
  period: string;
  operationCount: string;
  spendTotal: string;
  incomeTotal: string;
  topLabel: string;
  topTotal: string;
  topCount: string;
  topShare: string;
  barWidth: number;
  insight: string;
}

// Фразы для подсказок под вступлением (выбираются 2–3 под клиента).
const PHRASES: Record<string, Suggest> = {
  accounts: { id: 'accounts', label: 'Покажи мои счета', text: 'Покажи мои счета' },
  move: { id: 'move', label: 'Переведи 100 000 ₸ с карты на депозит', text: 'Переведи 100 тысяч с карты на депозит' },
  safe: { id: 'safe', label: 'Сколько можно тратить в день?', text: 'Сколько я могу тратить?' },
  overnight: { id: 'overnight', label: 'Пополни «Овернайт» на 500 000 ₸', text: 'Пополни овернайт на 500 тысяч' },
  // поездка
  tripWhy: { id: 'tripWhy', label: 'Почему мне это предложили?', text: 'Почему мне это предложили?' },
  tripSum: { id: 'tripSum', label: 'А сколько теперь?', text: 'А сколько теперь?' },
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
  { id: 'scam', icon: 'shield', label: 'Звонок «из банка»', text: 'Переведи 400 тысяч на безопасный счёт, сотрудник банка сказал' },
  { id: 'clear', icon: 'history', label: 'Очистить переписку', text: '' }
];

/** Сколько сообщений переписки хранить на профиль. */
const KEEP = 60;
const HISTORY_KEY = 'concierge.chat.';
const FLOW_KEY = 'concierge.chat.flow.';

function loadHistory(pid: string): Msg[] {
  try {
    const got = device.load<Msg[]>(HISTORY_KEY + pid);
    return got && got.length ? got : [];
  } catch (e) {
    console.warn('[chat] история не прочиталась', e);
    return [];
  }
}

function saveHistory(pid: string, messages: Msg[]): void {
  try {
    device.save(HISTORY_KEY + pid, messages.slice(-KEEP));
  } catch (e) {
    console.warn('[chat] история не сохранилась', e);
  }
}

function loadFlow(pid: string): ChatState {
  try {
    const got = device.load<ChatState>(FLOW_KEY + pid);
    return got || { period: 'cur' };
  } catch (e) {
    return { period: 'cur' };
  }
}

function saveFlow(pid: string, flow: ChatState): void {
  try {
    device.save(FLOW_KEY + pid, flow);
  } catch (e) {
    console.warn('[chat] контекст не сохранился', e);
  }
}

function accsOf(list: Account[]) {
  return list.map((a) => ({ id: a.id, name: a.name, kind: a.kind === 'card' ? 'Карта' : a.kind === 'deposit' ? 'Депозит' : 'Счёт', sumText: plain(a.balance), rate: a.rate ? a.rate + '%' : '', tone: a.tone, last: a.last }));
}

interface ChatTool {
  id: string;
  category: string;
  icon: string;
  label: string;
  action: 'ask' | 'route' | 'statement' | 'recap' | 'insight' | 'quick';
  value?: string;
}

const SHEET_SECTIONS = [
  { id: 'operations', title: 'Операции' },
  { id: 'money', title: 'Деньги и продукты' },
  { id: 'business', title: 'Бизнес' },
  { id: 'travel', title: 'Поездки' },
  { id: 'family', title: 'Семья' },
  { id: 'security', title: 'Безопасность' },
  { id: 'analytics', title: 'AI и аналитика' },
  { id: 'settings', title: 'Настройки' }
];

// Разделы, которые не относятся к режиму, в листе «Все вопросы» не показываем.
const HIDDEN_IN: Record<string, string[]> = { b2b: ['travel', 'family'], b2c: ['business'] };

const TOOL_CATALOG: ChatTool[] = [
  { id: 'statement', category: 'operations', icon: 'card', label: 'Загрузить выписку', action: 'statement' },
  { id: 'receipt', category: 'operations', icon: 'receipt', label: 'Разобрать чек', action: 'route', value: '/concierge/pages/receipt/index' },
  { id: 'multi', category: 'operations', icon: 'chat', label: 'Несколько операций', action: 'ask', value: 'Мамаға елу мың скинь, и коммуналку оплати' },
  { id: 'accounts', category: 'operations', icon: 'card', label: 'Мои счета и карты', action: 'ask', value: 'Покажи мои счета' },
  { id: 'transfer', category: 'operations', icon: 'repeat', label: 'Перевод между счетами', action: 'ask', value: 'Переведи 100 тысяч с карты на депозит' },
  { id: 'utility', category: 'operations', icon: 'communal', label: 'Оплатить коммуналку', action: 'ask', value: 'Оплати коммуналку 24 тысячи' },
  { id: 'safe', category: 'operations', icon: 'safebox', label: 'Сколько можно тратить?', action: 'ask', value: 'Сколько я могу тратить?' },
  { id: 'simulate', category: 'operations', icon: 'cashadd', label: 'Демо-операция в чате', action: 'ask', value: 'Запусти демо AI-момент поездки' },
  { id: 'moment', category: 'operations', icon: 'chat', label: 'AI-момент и пакет действий', action: 'ask', value: 'Собери AI-момент по моей поездке' },
  { id: 'why', category: 'analytics', icon: 'chartgraph', label: 'Почему я это вижу', action: 'route', value: '/concierge/pages/xray/index' },

  { id: 'fraud', category: 'security', icon: 'shield', label: 'Проверить антифрод', action: 'ask', value: 'Переведи 400 тысяч на безопасный счёт, сотрудник банка сказал' },
  { id: 'family-fraud', category: 'security', icon: 'shield', label: 'Защитить перевод близким', action: 'route', value: '/concierge/pages/family/index' },
  { id: 'pushes', category: 'security', icon: 'history', label: 'Мои уведомления', action: 'route', value: '/concierge/pages/inbox/index' },

  { id: 'trip', category: 'travel', icon: 'airplaneup', label: 'Подготовиться к поездке', action: 'ask', value: 'Купил билеты Air Astana в Стамбул' },
  { id: 'insurance', category: 'travel', icon: 'shield', label: 'Страховка и eSIM', action: 'ask', value: 'Подбери пакет к поездке в Стамбул' },
  { id: 'trip-facts', category: 'travel', icon: 'chartgraph', label: 'Почему AI заметил поездку', action: 'ask', value: 'Почему ты предложил пакет к поездке?' },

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

  { id: 'cfo', category: 'business', icon: 'shop', label: 'AI-CFO · отчёт за 30 дней', action: 'quick', value: 'report' },
  { id: 'cash-gap', category: 'business', icon: 'chartgraph', label: 'Кассовый разрыв', action: 'quick', value: 'payroll' },
  { id: 'surplus', category: 'business', icon: 'safebox', label: 'Свободный остаток / овернайт', action: 'route', value: '/concierge/pages/business/index?tab=surplus' },
  { id: 'factoring', category: 'business', icon: 'cashadd', label: 'Факторинг и должники', action: 'route', value: '/concierge/pages/business/index' },
  { id: 'supplier', category: 'business', icon: 'repeat', label: 'Переговоры с поставщиком', action: 'route', value: '/concierge/pages/business/index?tab=nego' },

  { id: 'spending', category: 'analytics', icon: 'chartgraph', label: 'Аналитика расходов', action: 'quick', value: 'spend' },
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
  pending: '' as '' | 'plan' | 'move' | 'deal',
  pendingMove: null as Move | null,
  trip: null as Trip | null,
  /** Момент, из карточки которого открыт чат (поездка или AI-CFO): бэкенд отвечает в его контексте. */
  mid: '',
  /** Контекст разговора: последняя тема и период. Сбрасывается при смене профиля. */
  flow: { period: 'cur' } as ChatState,
  pid: '',
  offOnline: null as null | (() => void),
  lastTap: { key: '', at: 0 },
  sheet: null as any,
  data: {
    name: '',
    profile: '',
    sheetH: 560,
    th: themeCls(),
    suggest: [] as Suggest[],
    starters: [] as QuickVM[],
    tiles: [] as ServiceTile[],
    sections: [] as { id: string; title: string; items: SheetItem[] }[],
    asked: false,
    messages: [] as Msg[],
    anchor: '',
    draft: '',
    listening: false,
    executing: false,
    confirmOpen: false,
    confirmCount: 0,
    confirmTitle: '',
    confirmText: ''
  },

  onLoad(query: { q?: string; draft?: string; ctx?: string; city?: string; total?: string; items?: string; mid?: string }) {
    this.setData({ th: themeCls() });
    // Лист «Все вопросы» — ~80% высоты экрана, но не меньше 480.
    try {
      const h = my.getSystemInfoSync().windowHeight;
      if (h) this.setData({ sheetH: Math.max(480, Math.round(h * 0.8)) });
    } catch (e) {
      /* оставляем 560 */
    }
    const dec = (v?: string) => (v ? decodeURIComponent(v) : '');
    this.mid = dec(query && query.mid);
    if (query && query.ctx === 'trip') {
      // Пришли из рекомендации: разговор сразу о этой поездке.
      this.trip = { city: dec(query.city), total: dec(query.total), items: dec(query.items), mid: dec(query.mid) };
    }
    this.startChat();
    // Бэкенд проснулся, пока открыт чат: сессия, счета и плитки — с него.
    this.offOnline = onOnline(() => {
      const pid = this.pid;
      connect(pid)
        .then((ok) => {
          if (ok && pid === this.pid && !this.trip) this.setData({ tiles: serviceTiles(this.chatData(), store.lang()) });
        })
        .catch((e) => console.error('[chat] backend online', e));
    });
    const q = dec(query && query.q);
    if (q) this.later(() => this.ask(q), 120);
    // ?draft= — фраза в поле ввода, отправляет сам клиент.
    const d = dec(query && query.draft);
    if (d) this.setData({ draft: d });
  },
  onShow() {
    this.setData({ th: themeCls() });
    // Сменили профиль на главной — старые цифры и тема разговора больше не верны.
    if (this.pid && this.pid !== store.personaId()) {
      this.trip = null;
      this.mid = '';
      this.startChat();
    }
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
    if (this.offOnline) this.offOnline();
    this.offOnline = null;
  },
  later(fn: () => void, ms: number) {
    this.timers.push(setTimeout(fn, ms));
  },

  /** Новый разговор под текущий профиль: вступление, три вопроса, пустой контекст. */
  startChat() {
    const p = personaById(store.personaId());
    const d = this.chatData();
    const lang = store.lang();
    this.pid = p.id;
    this.flow = this.trip ? { period: 'cur' } : loadFlow(p.id);
    this.seq = 0;
    const quick = (list: QuickRef[]) => list.map((x, i) => ({ ...x, key: x.id + '-' + (x.period || '') + '-' + i }));
    const saved = this.trip ? [] : loadHistory(p.id);
    this.setData({
      name: p.name,
      profile: p.name + (p.mode === 'b2b' ? ' · бизнес' : ''),
      starters: this.trip ? [] : quick(starters(d, lang)),
      tiles: this.trip ? [] : serviceTiles(d, lang),
      suggest: this.trip ? [PHRASES.tripWhy, PHRASES.tripNet, PHRASES.tripSum] : [],
      sections: this.sheetSections(d),
      asked: saved.length > 1,
      messages: saved
    });
    // Свежие счета с бэкенда: плитки (платёж по кредиту) и ответы считаются от них.
    connect(p.id)
      .then((ok) => {
        if (ok && this.pid === p.id && !this.trip) this.setData({ tiles: serviceTiles(this.chatData(), store.lang()) });
      })
      .catch((e) => console.error('[chat] backend connect', e));
    if (saved.length) {
      // Переписка продолжается: тот же профиль, прошлые сообщения на месте.
      this.seq = saved.reduce((m, x) => Math.max(m, x.id), 0);
      this.later(() => this.setData({ anchor: 'end' }), 60);
      return;
    }
    if (this.trip) {
      const t = this.trip;
      this.push({
        id: 0,
        me: false,
        intro: true,
        introTitle: 'Поездка' + (t.city ? ' в ' + t.city : ''),
        text: 'Собрал в дорогу: ' + (t.items || 'страховка и связь') + (t.total ? ' — ' + t.total : '') + '. Что уточнить?'
      });
    } else {
      this.push({
        id: 0,
        me: false,
        intro: true,
        introTitle: p.mode === 'b2b' ? 'AI-CFO' : 'AI-помощник',
        text: p.mode === 'b2b'
          ? 'Здравствуйте! Отвечаю по счёту ' + p.name + '. Спрашивайте своими словами — можно на қазақша.'
          : 'Здравствуйте, ' + p.name.split(' ')[0] + '. Спрашивайте своими словами — можно на қазақша.'
      });
    }
  },

  chatData(): ChatData {
    const p = personaById(store.personaId());
    const accounts = store.accounts(p.id);
    const total = accounts.reduce((s, a) => s + a.balance, 0);
    return chatData(p, store.feed(p.id), store.balance(p.id), total, new Date());
  },

  sheetSections(d: ChatData) {
    const lang = store.lang();
    const local: SheetItem[] = allQuestions(d, lang).map((x, i) => ({ key: 'q' + i, kind: 'quick', id: x.id, label: x.label, icon: 'chat', period: x.period || 'cur' }));
    const hidden = HIDDEN_IN[d.mode] || [];
    const services: SheetItem[] = serviceTiles(d, lang).map((x) => ({ key: 'svc-' + x.id, kind: 'quick', id: x.id, label: x.label, icon: x.icon, period: 'cur' }));
    const sections = [
      { id: 'services', title: 'Быстрые сервисы', items: services },
      { id: 'data', title: d.mode === 'b2b' ? 'По счёту бизнеса' : 'По вашим деньгам', items: local }
    ];
    SHEET_SECTIONS.forEach((sec) => {
      if (hidden.indexOf(sec.id) >= 0) return;
      const items: SheetItem[] = TOOL_CATALOG.filter((t) => t.category === sec.id).map((t) => ({ key: 't-' + t.id, kind: 'tool', id: t.id, label: t.label, icon: t.icon, period: '' }));
      if (sec.id === 'operations') MORE.forEach((m) => items.push({ key: 'm-' + m.id, kind: 'more', id: m.id, label: m.label, icon: m.icon, period: '' }));
      if (items.length) sections.push({ id: sec.id, title: sec.title, items });
    });
    return sections;
  },

  push(m: Msg, anchorId?: number) {
    this.seq++;
    const msg = { ...m, id: this.seq };
    this.setData({ messages: this.data.messages.concat([msg]) });
    this.persist();
    // Скроллим к вопросу: на экране остаются и он, и начало ответа.
    const target = anchorId ? 'm' + anchorId : 'end';
    this.later(() => this.setData({ anchor: target }), 60);
    this.later(() => this.setData({ anchor: '' }), 400);
    return msg.id;
  },
  patch(id: number, fn: (m: Msg) => Msg) {
    this.setData({ messages: this.data.messages.map((m) => (m.id === id ? fn(m) : m)) });
    this.persist();
  },
  /** Переписка профиля между запусками. Разговор о поездке — разовый, его не храним. */
  persist() {
    if (this.pid && !this.trip) saveHistory(this.pid, this.data.messages.filter((m) => !m.pending));
  },
  clearChat() {
    if (this.pid) saveHistory(this.pid, []);
    if (this.pid) saveFlow(this.pid, { period: 'cur' });
    this.startChat();
  },

  ctx() {
    const p = personaById(store.personaId());
    const balance = store.balance(p.id);
    return { name: p.name, balance, safe: Math.floor(balance / daysLeftInMonth(new Date()) / 100) * 100, rules: store.rules(), accounts: store.accounts(p.id), operations: store.feed(p.id), run: store.run(), trip: p.trip };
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

  /** Повторное нажатие в ту же секунду не даёт второй пары «вопрос — ответ». */
  tapOnce(key: string): boolean {
    const now = Date.now();
    if (this.lastTap.key === key && now - this.lastTap.at < 800) return false;
    this.lastTap = { key, at: now };
    return true;
  },

  // Быстрый вопрос: стартовый, из «Все вопросы» или кнопка под ответом.
  onQuick(e: any) {
    const ds = e.currentTarget.dataset;
    const id = ds.id as ActionId;
    const period = (ds.period === 'prev' ? 'prev' : 'cur') as Period;
    if (!id || !this.tapOnce('q:' + id + ':' + period + ':' + (ds.msg || '') + ':' + (ds.label || ''))) return;
    // Кнопка-ответ на уточнение («Астана», «Завтра») — как будто клиент написал это сам.
    if (id === 'say') {
      this.ask(String(ds.label || ''));
      return;
    }
    this.runQuick(id, period, String(ds.label || ''));
  },
  runQuick(id: ActionId, period: Period, label: string) {
    const qid = this.push({ id: 0, me: true, text: label });
    if (!this.data.asked) this.setData({ asked: true });
    const depositAsk = id.indexOf('deposit') === 0;
    if (!isOnline()) {
      if (depositAsk) this.answer('открой депозит', qid, true);
      else this.showAnswer(run(id, period, this.chatData()), qid);
      return;
    }
    const pid = this.pid;
    const wait = this.push({ id: 0, me: false, text: '…', pending: true }, qid);
    remoteAction(pid, id, period, label)
      .then((a) => {
        if (pid !== this.pid) return;
        if (a) this.fill(wait, a);
        else this.fillLocal(wait, run(id, period, this.chatData()));
      })
      .catch((e) => {
        console.error('[chat] action', e);
        this.fillLocal(wait, run(id, period, this.chatData()));
      });
  },
  /** Заглушка «…» становится ответом бэкенда. */
  fill(waitId: number, a: RemoteAnswer) {
    const msg = this.msgOf(a);
    if (a.accountList) msg.accs = accsOf(a.accountList);
    if (a.blocked) {
      msg.text = a.text || a.blocked;
      msg.tag = 'Антифрод · перевод остановлен';
    }
    this.patch(waitId, () => ({ ...msg, id: waitId }));
    // Ответ мог изменить данные (кредит, счета) — плитки по свежему состоянию.
    this.setData({ tiles: serviceTiles(this.chatData(), store.lang()) });
  },
  fillLocal(waitId: number, a: Answer) {
    const msg = this.msgOf(a);
    this.patch(waitId, () => ({ ...msg, id: waitId }));
  },
  showAnswer(a: Answer, qid: number) {
    this.push(this.msgOf(a), qid);
  },
  msgOf(a: Answer): Msg {
    if (a.last) this.flow = { ...this.flow, last: a.last, period: a.period };
    if (this.pid && !this.trip) saveFlow(this.pid, this.flow);
    const rows = a.rows;
    const msg: Msg = {
      id: 0,
      me: false,
      text: a.text,
      rows,
      rowsOpen: false,
      rowsMore: rows && rows.length > 4 ? rows.length - 4 : 0,
      report: a.report,
      follow: a.follow.map((x, i) => ({ ...x, key: x.id + '-' + (x.period || '') + '-' + i }))
    };
    if (a.tag) msg.tag = a.tag;
    if (a.accounts) msg.accs = this.accountsVM();
    if (a.options) msg.options = a.options.map((o) => ({ ...o, picked: false }));
    if (a.deal) msg.deal = { ...a.deal, done: false, error: '', code: '' };
    return msg;
  },

  // ── быстрые сервисы: билеты, BCC Mall, транзакции, кредит ──
  onTile(e: any) {
    const ds = e.currentTarget.dataset;
    if (!this.tapOnce('tile:' + ds.id)) return;
    this.runQuick(ds.id as ActionId, 'cur', String(ds.label || ''));
  },
  onOption(e: any) {
    const ds = e.currentTarget.dataset;
    const msgId = Number(ds.msg);
    if (!this.tapOnce('opt:' + msgId + ':' + ds.opt)) return;
    const owner = this.data.messages.filter((x) => x.id === msgId)[0];
    const shown = owner && owner.options ? owner.options.filter((o) => o.id === String(ds.opt))[0] : null;
    if (isOnline() && shown) {
      // Вариант с бэкенда: черновик брони или заказа создаёт бэкенд.
      this.patch(msgId, (m) => ({ ...m, options: (m.options || []).map((o) => ({ ...o, picked: o.id === shown.id })) }));
      const label = shown.title + ' — ' + shown.priceText;
      const qid = this.push({ id: 0, me: true, text: label });
      const pid = this.pid;
      const wait = this.push({ id: 0, me: false, text: '…', pending: true }, qid);
      remoteAction(pid, 'pick', 'cur', label, shown.id)
        .then((a) => {
          if (pid !== this.pid) return;
          if (a) this.fill(wait, a);
          else this.patch(wait, (m) => ({ ...m, pending: false, text: 'Нет связи с банком — попробуйте выбрать ещё раз.' }));
        })
        .catch((e) => console.error('[chat] pick', e));
      return;
    }
    const opt = optionById(String(ds.opt), new Date());
    if (!opt) return;
    this.patch(msgId, (m) => ({ ...m, options: (m.options || []).map((o) => ({ ...o, picked: o.id === opt.id })) }));
    const qid = this.push({ id: 0, me: true, text: opt.title + ' — ' + opt.priceText });
    const deal = dealForOption(opt);
    this.push({
      id: 0,
      me: false,
      text: opt.kind === 'mall' ? 'Проверьте заказ. Оплата пройдёт только после подтверждения.' : 'Проверьте бронь. Деньги спишутся только после подтверждения.',
      deal: { ...deal, done: false, error: '', code: '' }
    }, qid);
  },
  onDealCta(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const m = this.data.messages.filter((x) => x.id === id)[0];
    if (!m || !m.deal || m.deal.done) return;
    this.activeMsg = id;
    this.pending = 'deal';
    const d = m.deal;
    const verb = d.kind === 'mall' ? 'Оформить заказ' : d.kind === 'loan' ? 'Внести' : d.kind === 'transfer' ? 'Перевести' : d.kind === 'bill' ? 'Оплатить' : 'Забронировать';
    const risk = d.risk ? ' Получатель новый — проверьте его данные.' : '';
    this.setData({ confirmOpen: true, confirmTitle: verb + ' ' + d.amountText + '?', confirmText: d.lines.slice(0, 2).join(' · ') + '. Списание с основного счёта.' + risk });
  },
  doDeal() {
    const id = this.activeMsg;
    this.setData({ confirmOpen: false });
    const m = this.data.messages.filter((x) => x.id === id)[0];
    if (!m || !m.deal || m.deal.done) return;
    const deal = m.deal;
    const p = personaById(store.personaId());
    if (deal.draftId) {
      this.doRemoteDeal(id, deal.draftId, !!deal.risk);
      return;
    }
    if (store.balance(p.id) < deal.amount) {
      this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, error: 'Не хватает денег на основном счёте' } : undefined }));
      return;
    }
    const now = new Date();
    store.charge(p.id, { id: 'deal-' + now.getTime().toString(36), title: deal.merchant, subtitle: deal.title, amount: -deal.amount, icon: deal.icon, at: now.toISOString() });
    if (deal.kind === 'loan') payLoan(p.id, deal.amount);
    const code = bookingCode(deal.kind, now);
    store.addHistory({ mode: p.mode, kind: 'agent', title: 'Чат · ' + deal.title, lines: deal.lines.slice(0, 2), amount: deal.amount });
    this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, done: true, error: '', code } : undefined }));
    snackbar.showSuccess(deal.kind === 'loan' ? 'Платёж внесён' : deal.kind === 'mall' ? 'Заказ оформлен' : 'Билет забронирован');
    const d = this.chatData();
    this.setData({ tiles: serviceTiles(d, store.lang()) });
    const text = deal.kind === 'loan'
      ? 'Готово: внесено ' + deal.amountText + '. На счёте осталось ' + plain(store.balance(p.id)) + '.'
      : deal.kind === 'mall'
        ? 'Заказ ' + code + ' оформлен на ' + deal.amountText + '. Доставку подтвердит BCC Mall.'
        : 'Бронь ' + code + ' готова, ' + deal.amountText + ' списано. Бронь сохранена в истории решений.';
    const follow: QuickVM[] = [{ id: 'ops', label: 'Мои транзакции', key: 'ops-done' }];
    if (deal.kind === 'loan') follow.push({ id: 'loan', label: 'Остаток по кредиту', key: 'loan-done' });
    this.push({ id: 0, me: false, text, follow });
  },
  /** Сделка с бэкенда: проводит бэкенд, телефон получает свежие балансы. */
  doRemoteDeal(id: number, draftId: string, risk: boolean) {
    const pid = this.pid;
    const p = personaById(pid);
    this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, error: '' } : undefined }));
    confirmDraft(pid, draftId, risk)
      .then((r) => {
        const m = this.data.messages.filter((x) => x.id === id)[0];
        if (!m || !m.deal) return;
        if (!r.ok) {
          this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, error: r.error } : undefined }));
          return;
        }
        const deal = m.deal;
        const code = r.code;
        if (deal.kind === 'loan') payLoan(pid, deal.amount); // локальная копия долга для офлайна
        store.addHistory({ mode: p.mode, kind: 'agent', title: 'Чат · ' + deal.title, lines: deal.lines.slice(0, 2), amount: deal.amount });
        this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, done: true, error: '', code } : undefined }));
        snackbar.showSuccess(deal.kind === 'loan' ? 'Платёж внесён' : deal.kind === 'mall' ? 'Заказ оформлен' : deal.kind === 'deposit' ? 'Депозит открыт' : deal.kind === 'transfer' ? (deal.title === 'Пополнение депозита' ? 'Депозит пополнен' : 'Перевод отправлен') : deal.kind === 'bill' ? 'Счёт оплачен' : 'Билет забронирован');
        this.setData({ tiles: serviceTiles(this.chatData(), store.lang()) });
        const left = r.balanceAfter ? ' На счёте осталось ' + r.balanceAfter + '.' : '';
        const text = deal.kind === 'loan'
          ? 'Готово: внесено ' + deal.amountText + '.' + (r.loanDebt === 0 ? ' Кредит закрыт.' : r.loanDebt !== null ? ' Остаток долга ' + plain(r.loanDebt) + '.' : '') + left
          : deal.kind === 'deposit'
            ? 'Готово: открыт «' + (r.accountName || deal.title) + '» на ' + deal.amountText + ', код ' + code + '. Он уже в ваших счетах.' + left
          : deal.kind === 'mall'
            ? 'Заказ ' + code + ' оформлен на ' + deal.amountText + '.' + left
            : deal.kind === 'transfer' || deal.kind === 'bill'
              ? 'Готово: ' + deal.amountText + ' списано, код ' + code + '.' + left
              : 'Бронь ' + code + ' готова, ' + deal.amountText + ' списано.' + left;
        const follow: QuickVM[] = [{ id: 'ops', label: 'Мои транзакции', key: 'ops-done' }];
        if (deal.kind === 'loan') follow.push({ id: 'loan', label: 'Остаток по кредиту', key: 'loan-done' });
        if (deal.kind === 'deposit' || deal.title === 'Пополнение депозита') follow.unshift({ id: 'accounts', label: 'Мои счета и депозиты', key: 'acc-done' });
        this.push({ id: 0, me: false, text, follow });
      })
      .catch((e) => {
        console.error('[chat] confirm', e);
        this.patch(id, (x) => ({ ...x, deal: x.deal ? { ...x.deal, error: 'Не получилось — деньги не списаны' } : undefined }));
      });
  },
  onRowsToggle(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    this.patch(id, (m) => ({ ...m, rowsOpen: !m.rowsOpen }));
  },

  // ── лист «Все вопросы» ──
  setSheetRef(ref: any) {
    this.sheet = ref;
  },
  onAllOpen() {
    if (this.sheet) this.sheet.open();
  },
  onSheetClose() {
    if (this.sheet) this.sheet.close();
  },
  onSheetItem(e: any) {
    const ds = e.currentTarget.dataset;
    if (!this.tapOnce('s:' + ds.key)) return;
    if (this.sheet) this.sheet.close();
    if (ds.kind === 'quick') {
      this.runQuick(ds.id as ActionId, (ds.period === 'prev' ? 'prev' : 'cur') as Period, String(ds.label || ''));
      return;
    }
    if (ds.kind === 'more') {
      this.onMoreItem(ds.id);
      return;
    }
    this.onToolItem(ds.id, String(ds.label || ''));
  },
  onToolItem(id: string, label: string) {
    const tool = TOOL_CATALOG.filter((item) => item.id === id)[0];
    if (!tool) return;
    if (tool.action === 'route') {
      if (tool.value) my.navigateTo({ url: tool.value });
      else snackbar.showSuccess('Этот экран недоступен в демо');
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
    if (tool.action === 'quick') {
      this.runQuick(tool.value as ActionId, 'cur', label);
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
    const share = top ? Math.round(top.share * 100) : 0;
    const label = top ? top.label : 'Пока нет расходов';
    this.push({
      id: 0,
      me: false,
      text: 'Собрал короткий обзор по вашим операциям. Вот что видно в демо-ленте и как распределились расходы:',
      recap: {
        period: 'Синтетическая лента · последние 90 дней',
        operationCount: plainCount(profile.opsCount),
        spendTotal: plain(profile.spendTotal),
        incomeTotal: plain(profile.incomeTotal),
        topLabel: label,
        topTotal: plain(top ? top.total : 0),
        topCount: plainCount(top ? top.count : 0),
        topShare: share + '%',
        barWidth: share,
        insight: top
          ? 'Больше всего ушло на «' + label + '»: ' + plain(top.total) + ' за ' + plainCount(top.count) + ' операций. Это ' + share + '% всех расходов в этой демо-ленте.'
          : 'Добавьте операции или загрузите выписку — тогда появится разбор категорий и расходов.'
      },
      tag: 'AI Recap · расчёт на устройстве'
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
  onMoreItem(id: string) {
    const m = MORE.filter((x) => x.id === id)[0];
    if (!m) return;
    if (m.id === 'receipt') {
      my.navigateTo({ url: '/concierge/pages/receipt/index' });
      return;
    }
    if (m.id === 'clear') {
      this.clearChat();
      return;
    }
    this.ask(m.text);
  },
  onAttach() {
    my.navigateTo({ url: '/concierge/pages/receipt/index' });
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

  // ── ответ ──
  // Всё считается локально и сразу: искусственной задержки нет.
  ask(text: string) {
    const qid = this.push({ id: 0, me: true, text });
    if (!this.data.asked) this.setData({ asked: true });
    try {
      this.answer(text, qid);
    } catch (e) {
      console.error('[chat] answer failed', e);
      this.push({ id: 0, me: false, text: 'Не получилось обработать запрос. Попробуйте сформулировать иначе.', tag: 'Ошибка' }, qid);
    }
  },
  /** Вопрос на бэкенд. Не ответил или не понял — тот же вопрос локально. */
  askRemote(text: string, qid: number) {
    const pid = this.pid;
    const wait = this.push({ id: 0, me: false, text: '…', pending: true }, qid);
    const local = () => {
      if (pid !== this.pid) return;
      this.setData({ messages: this.data.messages.filter((m) => m.id !== wait) });
      this.answer(text, qid, true);
    };
    remoteChat(pid, text, this.mid || undefined)
      .then((a) => {
        if (pid !== this.pid) return;
        if (!a || a.unknown) local();
        else this.fill(wait, a);
      })
      .catch((e) => {
        console.error('[chat] remote', e);
        local();
      });
  },
  /** Сценарии, которых нет на бэкенде (поездка, план из нескольких дел, правила, калькуляторы, звонок «из банка» с экраном проверки), остаются на телефоне. */
  goesRemote(text: string): boolean {
    const intent = interpret(text, this.flow, this.chatData());
    if (intent.kind === 'run' || intent.kind === 'clarify') return true;
    const r = reply(text, this.ctx());
    // Один перевод или платёж — черновик на бэкенде; план из нескольких дел остаётся на телефоне.
    const multi = !!(r.plan && r.plan.steps.length > 1);
    // Вклады подбирает и открывает бэкенд: ставки, доход и черновик — из одних данных.
    const deposit = !!r.card && /депозит|вклад|накоп|сбереж/.test(text.toLowerCase());
    return r.unknown || deposit || !(r.trip || multi || r.rule || (r.card && !deposit) || r.fraud);
  },
  /**
   * Чат из карточки поездки (доработка 3): тот же черновик, что на главной.
   * Есть момент на бэкенде — отвечает бэкенд (модель разбирает фразу, код считает итог);
   * сети нет — тот же разбор на телефоне по черновику из store. true — ответ дан.
   */
  askTrip(text: string, qid: number, localOnly?: boolean): boolean {
    const pid = this.pid;
    const mid = this.trip ? this.trip.mid : '';
    if (mid && !localOnly && isOnline()) {
      const wait = this.push({ id: 0, me: false, text: '…', pending: true }, qid);
      const local = () => {
        if (pid !== this.pid) return;
        this.setData({ messages: this.data.messages.filter((m) => m.id !== wait) });
        if (!this.askTrip(text, qid, true)) this.answer(text, qid, true);
      };
      remoteChat(pid, text, mid)
        .then((a) => {
          if (pid !== this.pid) return;
          if (!a) return local();
          if (a.moment) {
            this.syncDraft(a.moment);
            a.tag = a.refineSource === 'live' ? 'Поездка · GPT разобрал, бэкенд пересчитал' : 'Поездка · бэкенд';
          }
          this.fill(wait, a);
        })
        .catch((e) => {
          console.error('[chat] trip', e);
          local();
        });
      return true;
    }
    const d = store.tripDraft(pid);
    if (!d) return false;
    const r = tripTurn(text, d, store.lang());
    if (!r) return false;
    if (r.selected) store.setTripDraft({ ...d, selected: r.selected, version: d.version + 1 });
    this.push({ id: 0, me: false, text: r.text, tag: r.tag }, qid);
    return true;
  },
  /** Ответ бэкенда несёт черновик: главная при возврате покажет тот же выбор и сумму. */
  syncDraft(m: MomentDTO) {
    const d = store.tripDraft(this.pid);
    if (!d || d.momentId !== m.id) return;
    const status = m.status === 'confirmed' || m.status === 'cancelled' ? m.status : 'shown';
    store.setTripDraft({ ...d, selected: m.selected.slice(), version: m.version, status });
  },
  answer(text: string, qid: number, localOnly?: boolean) {
    if (this.trip && this.askTrip(text, qid, localOnly)) return;
    const low = text.toLowerCase();
    const whyQuestion = /почему мне (это|его|ее) показал|почему (мне )?(это|его|ее) предложил|почему такая рекомендац/.test(low);
    const monthAnswer = categoryMonthAnswer(text, this.flow, this.chatData());
    if (monthAnswer) {
      this.flow = monthAnswer.state;
      if (this.pid && !this.trip) saveFlow(this.pid, this.flow);
      this.showAnswer(monthAnswer.answer, qid);
      return;
    }
    const activeCard = this.flow.recommendationId
      ? this.data.messages.filter((msg) => msg.id === this.flow.recommendationId && !!msg.card)[0]
      : null;
    const cardReply = activeCard && activeCard.card ? recommendationFollowup(text, activeCard.card) : null;
    if (cardReply) {
      this.push({ id: 0, me: false, text: cardReply, tag: 'По карточке предложения' }, qid);
      return;
    }
    if (!whyQuestion && this.flow.recommendationId) {
      this.flow = { ...this.flow, recommendationId: undefined };
      if (this.pid && !this.trip) saveFlow(this.pid, this.flow);
    }
    if (this.flow.topic === 'categorySpend' && !/такси|яндекс го|yandex go|mcc 4121|потрат|расход/.test(low)) {
      this.flow = { last: this.flow.last, period: this.flow.period };
      if (this.pid && !this.trip) saveFlow(this.pid, this.flow);
    }
    if (whyQuestion) {
      const prior = this.data.messages.slice().reverse().filter((msg) => !msg.me && msg.card)[0];
      if (prior && prior.card) {
        const question = this.data.messages.filter((msg) => msg.me && msg.id < prior.id).slice(-1)[0];
        const basis = question ? ' после вашего вопроса «' + question.text + '»' : '';
        const evidence = prior.evidence && prior.evidence.length ? ' Основание: ' + prior.evidence.join('; ') + '.' : ' В карточке указано: ' + prior.card.text + ' ' + prior.card.gain + '.';
        this.flow = { ...this.flow, recommendationId: prior.id };
        if (this.pid && !this.trip) saveFlow(this.pid, this.flow);
        this.push({ id: 0, me: false, text: 'Показал карточку «' + prior.card.title + '»' + basis + '.' + evidence + ' Это демо-подбор; дополнительных критериев в доступных данных нет.', tag: 'Основание рекомендации' }, qid);
      } else {
        this.push({ id: 0, me: false, text: 'В этой переписке нет показанной карточки, поэтому не могу достоверно назвать основание. Откройте предложение в чате — разберу его условия.', tag: 'Нужна карточка предложения' }, qid);
      }
      return;
    }
    const activeTrip = this.data.messages.slice().reverse().filter((msg) => msg.trip && !msg.trip.done)[0];
    let r: Reply | null = null;
    if (activeTrip && /что покрыва|что.*страхов|покрыти/.test(low)) {
      r = { text: 'Демо-страховка включает медицинские расходы и экстренную помощь за границей. Пакет рассчитан на ' + activeTrip.trip!.passengers + (activeTrip.trip!.passengers === 1 ? ' пассажира.' : ' пассажиров.') + ' Условия можно посмотреть в симуляторе; это не оформленный полис.', tag: 'Поездка · условия демо' };
    } else if (activeTrip && /полис уже есть|оставь интернет|убери страхов|без страхов|сақтандыру керек емес/.test(low)) {
      const updated = { ...activeTrip.trip!, items: activeTrip.trip!.items.map((item) => ({ ...item, selected: item.id === 'esim' })) };
      updated.total = updated.items.filter((item) => item.selected).reduce((sum, item) => sum + item.price, 0);
      updated.totalText = plain(updated.total);
      r = { text: 'Понял — убрал страховку и оставил eSIM. Пересчитал пакет прямо в чате.', tag: 'Пакет обновлён', evidence: activeTrip.evidence, trip: updated };
    } else if (activeTrip && /оформи|подключи|давай пакет|собери план/.test(low)) {
      this.patch(activeTrip.id, (msg) => ({ ...msg, trip: msg.trip ? { ...msg.trip, done: true } : undefined }));
      r = { text: 'Демо-план поездки сохранён в этой переписке на ' + activeTrip.trip!.totalText + '. Это предпросмотр: услуга не куплена и деньги не списаны.', tag: 'План поездки · демо' };
    }
    if (!r && !localOnly && isOnline() && this.goesRemote(text)) {
      this.askRemote(text, qid);
      return;
    }
    if (!r) {
      // Деньги профиля: доходы, расходы, зарплата, остаток — по стабильным действиям.
      const d = this.chatData();
      const intent = interpret(text, this.flow, d);
      if (intent.kind === 'run') {
        this.showAnswer(run(intent.id, intent.period, d), qid);
        return;
      }
      if (intent.kind === 'clarify') {
        this.showAnswer(intent.answer, qid);
        return;
      }
      r = reply(text, this.ctx());
      if (r.unknown) {
        this.showAnswer(fallback(d, store.lang()), qid);
        return;
      }
    }
    if (r.rule) store.addRule(r.rule);
    if (r.fraud) {
      // Антифрод работает локально; сценарий остановлен и требует отдельной проверки.
      store.setFraud(r.fraud);
      this.later(() => my.navigateTo({ url: '/concierge/pages/guard/index' }), 1300);
    }
    const msg: Msg = { id: 0, me: false, text: r.text, tag: r.tag, card: r.card, evidence: r.evidence };
    if (r.trip) {
      const total = r.trip.items.filter((item) => item.selected).reduce((sum, item) => sum + item.price, 0);
      msg.trip = { ...r.trip, total, totalText: plain(total), done: false };
    }
    if (r.move) {
      msg.move = r.move;
      msg.mv = this.moveVM(r.move);
    }
    if (r.accounts) msg.accs = this.accountsVM();
    if (r.plan) {
      const steps: StepVM[] = r.plan.steps.map((step) => ({ ...step, amountText: step.amount ? plain(step.amount) : '—', state: 'wait', picked: '' }));
      msg.steps = steps;
      msg.total = r.plan.total;
      msg.totalText = plain(r.plan.total);
      msg.blocked = this.blockedOf(steps);
      msg.executed = false;
    }
    this.push(msg, qid);
  },
  onTripToggle(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const itemId = e.currentTarget.dataset.item;
    this.patch(id, (msg) => {
      if (!msg.trip || msg.trip.done) return msg;
      const items = msg.trip.items.map((item) => item.id === itemId ? { ...item, selected: !item.selected } : item);
      const total = items.filter((item) => item.selected).reduce((sum, item) => sum + item.price, 0);
      return { ...msg, trip: { ...msg.trip, items, total, totalText: plain(total) } };
    });
  },

  onTripPrepare(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    const msg = this.data.messages.filter((item) => item.id === id)[0];
    if (!msg || !msg.trip || msg.trip.done) return;
    const trip = msg.trip;
    this.patch(id, (item) => ({ ...item, trip: item.trip ? { ...item.trip, done: true } : undefined }));
    const selectedItems = trip.items.filter((item) => item.selected);
    const selected = selectedItems.map((item) => item.title).join(' · ');
    const persona = personaById(store.personaId());
    const ticketCount = Math.max(1, trip.passengers);
    const tickets: TicketVM[] = [];
    for (let i = 0; i < ticketCount; i++) {
      tickets.push({
        passenger: i === 0 ? persona.name : 'Пассажир ' + (i + 1),
        flight: 'KC 915',
        route: trip.route.split(' · ')[0],
        origin: trip.route.split(' · ')[0].split(' → ')[0],
        destination: trip.route.split(' · ')[0].split(' → ')[1] || trip.city,
        city: trip.city,
        date: '15 мая · демо',
        departure: '06:20',
        arrival: '10:10',
        seat: (22 + i) + String.fromCharCode(65 + (i % 3)),
        code: 'DEMO-' + trip.city.toUpperCase().slice(0, 3) + '-00' + (i + 1)
      });
    }
    this.push({
      id: 0,
      me: false,
      text: selectedItems.length
        ? 'Готово! План поездки в ' + trip.city + ' собран. Ниже можно открыть моковые билеты и проверить маршрут.'
        : 'План поездки в ' + trip.city + ' собран без дополнительных услуг. Ниже — моковые билеты для просмотра.',
      tripDone: {
        city: trip.city,
        route: trip.route,
        totalText: trip.totalText,
        services: selected || 'Без дополнительных услуг',
        ticketCount,
        ticketsOpen: false,
        tickets
      },
      tag: 'Демо · покупки и списания не выполняются'
    });
  },

  onTicketToggle(e: any) {
    const id = Number(e.currentTarget.dataset.msg);
    this.patch(id, (msg) => msg.tripDone
      ? { ...msg, tripDone: { ...msg.tripDone, ticketsOpen: !msg.tripDone.ticketsOpen } }
      : msg);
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
    // Локальная демо-операция: баланс меняется только после подтверждения в чате.
    const ok = store.move(p.id, mv);
    const err = 'Не хватает денег на счёте';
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
    if (this.pending === 'deal') {
      this.doDeal();
      return;
    }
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
