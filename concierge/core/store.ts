// Состояние консьержа между экранами и запусками.
// Настройки, согласие, скрытые карточки, история и метрики хранятся между
// запусками (M-08, M-10, M-12, X-03). Балансы и ленты живут в памяти,
// «Сброс» (M-02) возвращает начальные. Всё синтетическое.

import type { Category, Decision, Mode, PaymentEvent, Prefs } from './engine';
import { personaById, PERSONAS } from './data';
import type { FeedOp } from './data';
import type { Lang } from './i18n';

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
  channel: 'sandbox' | 'demo';
}

export interface Rule {
  id: string;
  text: string;
  what: string;
  limit: number;
  when: string;
  on: boolean;
}

interface Persisted {
  consent: boolean;
  consentAsked: boolean;
  hintsOn: boolean;
  categoriesOff: Category[];
  hidden: { key: string; label: string }[];
  weeklyLimit: number;
  shownAt: number[];
  lang: Lang;
  live: boolean;
  history: HistoryItem[];
  metrics: { shown: number; accepted: number; hidden: number; skipped: number; reminders: number; warnings: number };
  rules: Rule[];
}

const DEFAULTS: Persisted = {
  consent: false,
  consentAsked: false,
  hintsOn: true,
  categoriesOff: [],
  hidden: [],
  weeklyLimit: 2,
  shownAt: [],
  lang: 'ru',
  live: false,
  history: [],
  metrics: { shown: 0, accepted: 0, hidden: 0, skipped: 0, reminders: 0, warnings: 0 },
  rules: [
    { id: 'r1', text: 'Коммуналку плати сам до 25 000 ₸', what: 'Коммунальные', limit: 25000, when: 'по квитанции', on: true },
    { id: 'r2', text: 'Маме 50 000 ₸ каждое 1-е число', what: 'Перевод маме', limit: 50000, when: '1-е число', on: true }
  ]
};

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

let p: Persisted = Object.assign(clone(DEFAULTS), disk.load() || {});

// Сессия: балансы и ленты персон, выполненные действия, последний прогон.
interface Session {
  mode: Mode;
  personaId: Record<Mode, string>;
  balances: Record<string, number>;
  feeds: Record<string, FeedOp[]>;
  fired: Record<string, boolean>;
  done: Record<string, Done>;
  run: Run | null;
}

function freshSession(): Session {
  const balances: Record<string, number> = {};
  const feeds: Record<string, FeedOp[]> = {};
  PERSONAS.forEach((x) => {
    balances[x.id] = x.balance;
    feeds[x.id] = x.feed.slice();
  });
  return { mode: 'b2c', personaId: { b2c: 'aigerim', b2b: 'coffee' }, balances, feeds, fired: {}, done: {}, run: null };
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
  live(): boolean {
    return p.live;
  },
  setLive(on: boolean): void {
    p.live = on;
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
  balance(id: string): number {
    return s.balances[id];
  },
  feed(id: string): FeedOp[] {
    return s.feeds[id].slice();
  },
  /** Провести платёж один раз (M-02). Повтор того же события — false. */
  applyPayment(personaId: string, eventKey: string, op: FeedOp): boolean {
    if (s.fired[eventKey]) return false;
    s.fired[eventKey] = true;
    s.balances[personaId] += op.amount;
    s.feeds[personaId].unshift(op);
    return true;
  },
  fired(eventKey: string): boolean {
    return !!s.fired[eventKey];
  },
  charge(personaId: string, op: FeedOp): void {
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
