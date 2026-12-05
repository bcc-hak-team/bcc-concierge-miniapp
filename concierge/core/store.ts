// Состояние консьержа между экранами и запусками.
// Настройки, согласие, скрытые карточки, история и метрики хранятся между
// запусками (M-08, M-10, M-12, X-03). Балансы и ленты живут в памяти,
// «Сброс» (M-02) возвращает начальные. Всё синтетическое.

import type { TripDraft } from './trip-chat';
import type { Category, Decision, Mode, PaymentEvent, Prefs } from './engine';
import { personaById, PERSONAS } from './data';
import type { FeedOp } from './data';
import type { Lang } from './i18n';
import type { FraudCase } from './fraud';
import { extraAccounts } from './accounts';
import type { Account, Move } from './accounts';

const KEY = 'concierge.v1';

// Хранилище: на телефоне — my.*Storage (через тот же вызов, что device.save),
// в тестах (node) — память.
const disk = {
  load(): Persisted | null {
    try {
      if (typeof my === 'undefined') return null;
      const res = my.getStorageSync({ key: KEY }) as { data?: Persisted } | undefined;
      return res && res.data ? res.data : null;
    } catch (e) {
      return null;
    }
  },
  save(v: Persisted): void {
    try {
      if (typeof my !== 'undefined') my.setStorageSync({ key: KEY, data: v });
    } catch (e) {
      console.warn('[concierge] не сохранилось', e);
    }
  }
};

export interface ToolCall {
  name: string;
  input: string;
  output: string;
  ms: number;
}

export interface RefineLog {
  text: string;
  result: string;
  source: 'live' | 'demo';
}

/** Последний прогон для X-Ray (X-01, G-07). */
export interface Run {
  event: PaymentEvent;
  personaName: string;
  decision: Decision;
  tools: ToolCall[];
  refines: RefineLog[];
  version: number;
  total: number;
  outcome: string;
  ms: number;
  at: string;
  source: 'live' | 'demo';
  /** Прогон на бэкенде: X-Ray берёт его журнал через GET /runs/{id}. */
  runId?: string;
}

export interface HistoryItem {
  id: string;
  at: string;
  mode: Mode;
  kind: 'done' | 'hidden' | 'skipped' | 'reminder' | 'agent';
  title: string;
  lines: string[];
  amount: number;
}

export interface Done {
  title: string;
  lines: string[];
  total: number;
  receiptNo: string;
  channel: 'sandbox' | 'demo' | 'backend';
}

export interface Rule {
  id: string;
  text: string;
  what: string;
  limit: number;
  when: string;
  on: boolean;
}

export interface LocalNotification {
  id: string;
  kind: 'transaction' | 'interest' | 'reminder';
  rule: string;
  title: string;
  body: string;
  evidence: string[];
  source: 'mock';
  target: 'home' | 'chat' | 'money' | 'family' | 'afford' | 'services';
  cta: string;
  priority: number;
  createdAt: string;
  readAt?: string;
  openedAt?: string;
}

interface Persisted {
  consent: boolean;
  consentAsked: boolean;
  onboarded: boolean;
  hintsOn: boolean;
  categoriesOff: Category[];
  hidden: { key: string; label: string }[];
  weeklyLimit: number;
  shownAt: number[];
  lang: Lang;
  live: boolean;
  /** Счета, операции, переводы, антифрод и чат — с бэкенда (откат на телефон). */
  backend: boolean;
  history: HistoryItem[];
  metrics: { shown: number; accepted: number; hidden: number; skipped: number; reminders: number; warnings: number };
  rules: Rule[];
  notifications: LocalNotification[];
}

const DEFAULTS: Persisted = {
  consent: false,
  consentAsked: false,
  onboarded: false,
  hintsOn: true,
  categoriesOff: [],
  hidden: [],
  weeklyLimit: 2,
  shownAt: [],
  lang: 'ru',
  live: false,
  backend: true,
  history: [],
  metrics: { shown: 0, accepted: 0, hidden: 0, skipped: 0, reminders: 0, warnings: 0 },
  rules: [
    { id: 'r1', text: 'Коммуналку плати сам до 25 000 ₸', what: 'Коммунальные', limit: 25000, when: 'по квитанции', on: true },
    { id: 'r2', text: 'Маме 50 000 ₸ каждое 1-е число', what: 'Перевод маме', limit: 50000, when: '1-е число', on: true }
  ],
  notifications: []
};

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

let p: Persisted = Object.assign(clone(DEFAULTS), disk.load() || {});
p.notifications = p.notifications || [];

// Сессия: балансы и ленты персон, выполненные действия, последний прогон.
interface Session {
  mode: Mode;
  personaId: Record<Mode, string>;
  balances: Record<string, number>;
  feeds: Record<string, FeedOp[]>;
  fired: Record<string, boolean>;
  done: Record<string, Done>;
  run: Run | null;
  fraud: FraudCase | null;
  extra: Record<string, Account[]>;
  /** Чат → главная: уточнить пакет или открыть карточку предложения. */
  handoff: Handoff | null;
  /** Черновик пакета поездки: карточка на главной и чат правят один и тот же выбор. */
  tripDraft: TripDraft | null;
  /** Счета и лента с бэкенда; есть — показываем их вместо демо-данных телефона. */
  remote: Record<string, RemoteBank>;
}

export interface RemoteBank {
  accounts: Account[];
  feed: FeedOp[];
  at: number;
}

export interface Handoff {
  kind: 'refine' | 'open';
  text?: string;
}

function freshSession(): Session {
  const balances: Record<string, number> = {};
  const feeds: Record<string, FeedOp[]> = {};
  const extra: Record<string, Account[]> = {};
  PERSONAS.forEach((x) => {
    balances[x.id] = x.balance;
    feeds[x.id] = x.feed.slice();
    extra[x.id] = extraAccounts(x.mode);
  });
  return { mode: 'b2c', personaId: { b2c: 'aigerim', b2b: 'coffee' }, balances, feeds, fired: {}, done: {}, run: null, fraud: null, extra, handoff: null, tripDraft: null, remote: {} };
}

let s: Session = freshSession();
const listeners: (() => void)[] = [];

function persist(): void {
  disk.save(p);
  listeners.forEach((fn) => fn());
}

const WEEK = 7 * 24 * 3600 * 1000;

export function nowTime(): string {
  const d = new Date();
  const z = (n: number) => (n < 10 ? '0' : '') + n;
  return z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds());
}

export const store = {
  // ── настройки и согласие (M-08, M-10, M-11) ──
  prefs(): Prefs {
    const since = Date.now() - WEEK;
    return {
      hintsOn: p.hintsOn,
      categoriesOff: p.categoriesOff.slice(),
      hidden: p.hidden.map((h) => h.key),
      consent: p.consent,
      weeklyLimit: p.weeklyLimit,
      shownThisWeek: p.shownAt.filter((t) => t > since).length
    };
  },
  raw(): Persisted {
    return clone(p);
  },
  // ── S-05 · текущий случай антифрода (сессия) ──
  fraud(): FraudCase | null {
    return s.fraud;
  },
  setFraud(c: FraudCase | null): void {
    s.fraud = c;
  },
  setHandoff(h: Handoff | null): void {
    s.handoff = h;
  },
  tripDraft(personaId: string): TripDraft | null {
    const d = s.tripDraft;
    return d && d.personaId === personaId ? { ...d, selected: d.selected.slice(), services: d.services.slice() } : null;
  },
  setTripDraft(d: TripDraft | null): void {
    s.tripDraft = d;
  },
  /** Забрать поручение из чата (одноразово). */
  takeHandoff(): Handoff | null {
    const h = s.handoff;
    s.handoff = null;
    return h;
  },

  onboarded(): boolean {
    return p.onboarded;
  },
  setOnboarded(v: boolean): void {
    p.onboarded = v;
    persist();
  },
  consentAsked(): boolean {
    return p.consentAsked;
  },
  setConsent(on: boolean): void {
    p.consent = on;
    p.consentAsked = true;
    persist();
  },
  setHints(on: boolean): void {
    p.hintsOn = on;
    persist();
  },
  categoryOn(c: Category): boolean {
    return p.categoriesOff.indexOf(c) < 0;
  },
  setCategory(c: Category, on: boolean): void {
    p.categoriesOff = p.categoriesOff.filter((x) => x !== c);
    if (!on) p.categoriesOff.push(c);
    persist();
  },
  setWeeklyLimit(n: number): void {
    p.weeklyLimit = n;
    persist();
  },
  markShown(): void {
    p.shownAt.push(Date.now());
    p.metrics.shown++;
    persist();
  },
  clearShown(): void {
    p.shownAt = [];
    persist();
  },
  lang(): Lang {
    return p.lang;
  },
  setLang(l: Lang): void {
    p.lang = l;
    persist();
  },
  notifications(): LocalNotification[] {
    return (p.notifications || []).map((n) => clone(n));
  },
  addNotification(n: LocalNotification): boolean {
    if ((p.notifications || []).some((x) => x.id === n.id)) return false;
    p.notifications.unshift(clone(n));
    p.notifications = p.notifications.slice(0, 50);
    persist();
    return true;
  },
  markNotification(id: string, action: 'read' | 'open'): void {
    const at = new Date().toISOString();
    p.notifications = (p.notifications || []).map((n) => n.id === id ? Object.assign({}, n, action === 'read' ? { readAt: at } : { openedAt: at, readAt: n.readAt || at }) : n);
    persist();
  },
  backend(): boolean {
    return false;
  },
  setBackend(on: boolean): void {
    p.backend = false;
    s.remote = {};
    persist();
  },
  remote(id: string): RemoteBank | null {
    return s.remote[id] || null;
  },
  setRemote(id: string, accounts: Account[], feed: FeedOp[]): void {
    s.remote[id] = { accounts, feed, at: Date.now() };
  },
  live(): boolean {
    return false;
  },
  setLive(_on: boolean): void {
    p.live = false;
    persist();
  },

  hide(key: string, label: string): void {
    if (!p.hidden.some((h) => h.key === key)) p.hidden.push({ key, label });
    p.metrics.hidden++;
    persist();
  },
  unhide(key: string): void {
    p.hidden = p.hidden.filter((h) => h.key !== key);
    persist();
  },
  hiddenList(): { key: string; label: string }[] {
    return p.hidden.slice();
  },

  // ── метрики (X-03) ──
  metrics() {
    return clone(p.metrics);
  },
  count(k: 'accepted' | 'skipped' | 'reminders' | 'warnings'): void {
    p.metrics[k]++;
    persist();
  },

  // ── история (M-12) ──
  history(): HistoryItem[] {
    return p.history.slice();
  },
  addHistory(h: Omit<HistoryItem, 'id' | 'at'>): void {
    p.history.unshift(Object.assign({ id: 'h' + Date.now() + Math.floor(Math.random() * 1000), at: nowTime() }, h));
    p.history = p.history.slice(0, 50);
    persist();
  },

  // ── доверенность агенту (I-11) ──
  rules(): Rule[] {
    return p.rules.slice();
  },
  /** Правила с бэкенда заменяют локальные (источник истины — сервер). */
  setRules(list: Rule[]): void {
    p.rules = list.slice();
    persist();
  },
  addRule(r: Rule): void {
    p.rules.unshift(r);
    persist();
  },
  toggleRule(id: string): void {
    p.rules.forEach((r) => {
      if (r.id === id) r.on = !r.on;
    });
    persist();
  },
  removeRule(id: string): void {
    p.rules = p.rules.filter((r) => r.id !== id);
    persist();
  },

  // ── сессия: режим, персона, баланс, лента (M-01, M-02) ──
  mode(): Mode {
    return s.mode;
  },
  setMode(m: Mode): void {
    s.mode = m;
  },
  personaId(m?: Mode): string {
    return s.personaId[m || s.mode];
  },
  setPersona(id: string): void {
    const x = personaById(id);
    s.personaId[x.mode] = id;
  },
  /** Все счета персоны: основная карта (баланс персоны) + остальные. */
  accounts(id: string): Account[] {
    const r = s.remote[id];
    if (r) return r.accounts.map((a) => ({ ...a }));
    const p = personaById(id);
    const main: Account =
      p.mode === 'b2c'
        ? { id: 'main', kind: 'card', name: '#картакарта', last: '4417', brand: 'VISA', balance: s.balances[id], tone: 'green' }
        : { id: 'main', kind: 'account', name: 'Бизнес-счёт', last: '0921', brand: 'KZT', balance: s.balances[id], tone: 'dark' };
    return [main].concat(s.extra[id].map((a) => ({ ...a })));
  },
  /** Перевод между своими счетами. false — не хватает денег или счёт не найден. */
  move(id: string, m: Move): boolean {
    const list = store.accounts(id);
    const from = list.filter((a) => a.id === m.fromId)[0];
    const to = list.filter((a) => a.id === m.toId)[0];
    if (!from || !to || m.amount <= 0 || from.balance < m.amount) return false;
    const r = s.remote[id];
    if (r) {
      r.accounts = r.accounts.map((a) => (a.id === m.fromId ? { ...a, balance: a.balance - m.amount } : a.id === m.toId ? { ...a, balance: a.balance + m.amount } : a));
      r.feed.unshift({ id: 'mv-' + Date.now().toString(36), title: 'Между своими счетами', subtitle: from.name + ' → ' + to.name, amount: -m.amount, icon: '⇄' });
      return true;
    }
    const add = (accId: string, v: number) => {
      if (accId === 'main') s.balances[id] += v;
      else s.extra[id] = s.extra[id].map((a) => (a.id === accId ? { ...a, balance: a.balance + v } : a));
    };
    add(m.fromId, -m.amount);
    add(m.toId, m.amount);
    s.feeds[id].unshift({ id: 'mv-' + Date.now().toString(36), title: 'Между своими счетами', subtitle: from.name + ' → ' + to.name, amount: m.toId === 'main' ? m.amount : -m.amount, icon: '⇄' });
    return true;
  },

  balance(id: string): number {
    const r = s.remote[id];
    if (r && r.accounts.length) return r.accounts[0].balance;
    return s.balances[id];
  },
  feed(id: string): FeedOp[] {
    const r = s.remote[id];
    if (r) return r.feed.slice();
    return s.feeds[id].slice();
  },
  /** Импортированные операции становятся частью локальной ленты и аналитики, баланс не меняется. */
  importOperations(id: string, operations: FeedOp[]): number {
    const existing = s.feeds[id];
    const known = new Set(existing.map((op) => op.id));
    const added = operations.filter((op) => !known.has(op.id));
    s.feeds[id] = added.concat(existing);
    return added.length;
  },
  /** Провести платёж один раз (M-02). Повтор того же события — false. */
  applyPayment(personaId: string, eventKey: string, op: FeedOp): boolean {
    if (s.fired[eventKey]) return false;
    s.fired[eventKey] = true;
    store.charge(personaId, op);
    return true;
  },
  fired(eventKey: string): boolean {
    return !!s.fired[eventKey];
  },
  charge(personaId: string, op: FeedOp): void {
    const r = s.remote[personaId];
    if (r && r.accounts.length) {
      r.accounts[0] = { ...r.accounts[0], balance: r.accounts[0].balance + op.amount };
      r.feed.unshift(op);
      return;
    }
    s.balances[personaId] += op.amount;
    s.feeds[personaId].unshift(op);
  },

  /** Результат действия по ключу «событие:версия пакета». Повтор возвращает прежний (G-05). */
  done(key: string): Done | null {
    return s.done[key] || null;
  },
  saveDone(key: string, d: Done): void {
    s.done[key] = d;
  },
  run(): Run | null {
    return s.run;
  },
  setRun(r: Run | null): void {
    s.run = r;
  },

  /** Сброс демо (M-02): балансы, ленты, прогон, скрытые и лимит. Согласие и язык остаются. */
  reset(): void {
    const mode = s.mode;
    const ids = s.personaId;
    s = freshSession();
    s.mode = mode;
    s.personaId = ids;
    p.hidden = [];
    p.shownAt = [];
    p.notifications = [];
    persist();
  },
  /** Полный сброс, как при первом запуске. */
  factoryReset(): void {
    p = clone(DEFAULTS);
    s = freshSession();
    persist();
  },

  subscribe(fn: () => void): () => void {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }
};
