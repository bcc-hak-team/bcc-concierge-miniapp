// Связка консьержа с бэкендом: данные банка, переводы, антифрод, чат.
// Каждая функция при отказе бэкенда возвращает null — экран остаётся на
// правилах и демо-данных телефона. Суммы с бэкенда приходят в тенге.

import { request } from './api';
import { store } from './store';
import { personaById } from './data';
import type { Account, AccountKind, Move } from './accounts';
import type { FeedOp } from './data';
import type { FraudCase, FraudStatus } from './fraud';
import type { Category, Decision, Forecast, PaymentEvent, Refine, Service, Source } from './engine';
import type { HistoryItem, Rule, ToolCall } from './store';

interface BankAccountDTO {
  id: string;
  kind: string;
  name: string;
  last4: string;
  brand: string;
  balance: number;
  rate?: number;
}

interface BankOperationDTO {
  id: string;
  title: string;
  subtitle: string;
  amount: number;
  mcc?: string;
  at?: string;
  accountId?: string;
}

interface FraudCaseDTO {
  caseId: string;
  score: number;
  status: string;
  reasons: { id: string; weight: number; title: string }[];
  trustedContact: string;
  message: string;
}

function toneOf(a: BankAccountDTO): Account['tone'] {
  const n = a.name.toLowerCase();
  if (a.kind === 'deposit') return 'gold';
  if (n.indexOf('gold') >= 0) return 'red';
  if (n.indexOf('bccpay') >= 0) return 'gray';
  if (n.indexOf('бизнес-счёт') >= 0 || n.indexOf('бизнес-счет') >= 0) return 'dark';
  if (a.kind === 'account') return 'blue';
  return 'green';
}

function kindOf(k: string): AccountKind {
  return k === 'deposit' || k === 'account' ? k : 'card';
}

/** Роль счёта, как у демо-данных телефона: её ищут parseMove и экраны. */
function roleOf(a: BankAccountDTO): string {
  const n = a.name.toLowerCase();
  if (a.kind === 'deposit') return n.indexOf('овернайт') >= 0 ? 'overnight' : 'saving';
  if (a.kind === 'account') return n.indexOf('бизнес') >= 0 ? 'main' : 'current';
  if (n.indexOf('bccpay') >= 0) return 'bccpay';
  if (n.indexOf('gold') >= 0) return 'gold';
  if (n.indexOf('бизнес') >= 0) return 'bizcard';
  return 'main';
}

/** Счета бэкенда → счета телефона: id = роль (без повторов), remoteId = id бэкенда. */
export function toAccounts(list: BankAccountDTO[]): Account[] {
  const used: Record<string, boolean> = {};
  return list.map((a) => {
    const acc = toAccount(a);
    const role = roleOf(a);
    acc.id = used[role] ? a.id : role;
    used[acc.id] = true;
    return acc;
  });
}

export function toAccount(a: BankAccountDTO): Account {
  const acc: Account = { id: a.id, remoteId: a.id, kind: kindOf(a.kind), name: a.name, last: a.last4, brand: a.brand, balance: a.balance, tone: toneOf(a) };
  if (a.rate) acc.rate = a.rate;
  return acc;
}

export function toFeedOp(o: BankOperationDTO): FeedOp {
  const title = o.title || 'Операция';
  return { id: o.id, title, subtitle: o.subtitle || '', amount: o.amount, mcc: o.mcc || '', at: o.at || '', accountId: o.accountId || '', icon: o.amount > 0 && /зарплат|зачисл/i.test(title) ? '₸' : title.charAt(0).toUpperCase() };
}

/** Передать историю операций персоны на сервер для профиля и персональных пушей. */
export async function syncTransactionsRemote(personaId: string): Promise<boolean> {
  // store.feed() is the live feed when /accounts and /operations were loaded;
  // it also includes the operation just created by the simulator. Fall back
  // to the persona seed only before the backend has supplied a feed.
  const feed = store.remote(personaId) ? store.feed(personaId) : personaById(personaId).feed;
  const now = Date.now();
  const transactions = feed.map((op, index) => {
    const fromSubtitle = op.subtitle.match(/MCC\s*(\d{4})/i);
    return {
      id: personaId + ':' + op.id,
      merchant: op.title,
      mcc: op.mcc || (fromSubtitle ? fromSubtitle[1] : ''),
      amount: op.amount,
      at: op.at || new Date(now - (index + 1) * 24 * 60 * 60 * 1000).toISOString(),
      accountId: op.accountId || 'main'
    };
  });
  const r = await request<{ accepted: number }>('POST', '/transactions/sync', { transactions });
  return r.ok;
}

/** Счета и последние операции персоны → store. true — данные с бэкенда. */
export async function syncBank(personaId: string): Promise<boolean> {
  const [acc, ops] = await Promise.all([
    request<{ accounts: BankAccountDTO[] }>('GET', '/accounts'),
    request<{ operations: BankOperationDTO[] }>('GET', '/operations?limit=20')
  ]);
  if (!acc.ok || !acc.data || !acc.data.accounts || !acc.data.accounts.length) return false;
  // Персону могли сменить, пока шёл запрос: заголовок уже был другим.
  if (store.personaId() !== personaId) return false;
  const feed = ops.ok && ops.data && ops.data.operations ? ops.data.operations.map(toFeedOp) : store.feed(personaId);
  // Основной счёт — первым: на него смотрят баланс и платежи консьержа.
  const accounts = toAccounts(acc.data.accounts);
  accounts.sort((x, y) => (x.id === 'main' ? -1 : y.id === 'main' ? 1 : 0));
  store.setRemote(personaId, accounts, feed);
  return true;
}

export interface TransferOutcome {
  ok: boolean;
  /** Пусто — бэкенд не ответил, вызывающий переводит на телефоне. */
  error: string;
  source: 'live' | 'demo';
}

export interface ChatOfferDTO {
  productId: string;
  productName: string;
  category: string;
  badge: string;
  headline: string;
  ctaLabel: string;
  estimatedBenefit: string;
  rateOrBonus: string;
  reason: string;
  suggestedAmount: number;
  suggestedTerm: number;
  targetTab: string;
  prefill?: { productId: string; amount: number; termMonths: number; purpose: string };
}

/** Между своими счетами: preview → confirm (деньги двигаются только во втором). */
export async function moveRemote(personaId: string, m: Move): Promise<TransferOutcome | null> {
  const list = store.accounts(personaId);
  const rid = (id: string) => {
    const acc = list.filter((x) => x.id === id)[0];
    return acc && acc.remoteId ? acc.remoteId : id;
  };
  const pre = await request<{ previewId: string }>('POST', '/transfers/preview', { fromId: rid(m.fromId), toId: rid(m.toId), amount: m.amount });
  if (!pre.ok) return pre.status >= 400 && pre.status < 500 ? { ok: false, error: pre.error, source: 'live' } : null;
  if (!pre.data || !pre.data.previewId) return null;
  const key = pre.data.previewId + ':' + Date.now().toString(36);
  const body = { previewId: pre.data.previewId, idempotencyKey: key };
  let conf = await request<{ accounts?: BankAccountDTO[]; operations?: BankOperationDTO[] }>('POST', '/transfers/confirm', body);
  // Бэкенд мог уже провести перевод: локальный откат = двойное списание. Повтор с тем же ключом безопасен.
  if (!conf.ok && !(conf.status >= 400 && conf.status < 500)) conf = await request('POST', '/transfers/confirm', body);
  await syncBank(personaId);
  if (!conf.ok) return { ok: false, error: conf.status >= 400 && conf.status < 500 ? conf.error : 'Банк не ответил. Проверьте баланс перед повтором', source: 'live' };
  return { ok: true, error: '', source: 'live' };
}

function statusOf(s: string): { status: FraudStatus; code: string } {
  if (s === 'HELD') return { status: 'held', code: 'ON_HOLD' };
  if (s === 'STEP_UP') return { status: 'confirm', code: 'STEP_UP' };
  return { status: 'allow', code: 'ALLOW' };
}

/** Перепроверить локальный кейс в риск-сервисе бэкенда. null — оставить решение телефона. */
export async function fraudRemote(local: FraudCase): Promise<FraudCase | null> {
  const e = local.event;
  const r = await request<FraudCaseDTO>('POST', '/fraud/check', {
    recipient: e.payee,
    amount: e.amount,
    activeCall: e.callMin > 0,
    isNewRecipient: e.payeeNew,
    newDevice: e.newDevice,
    note: e.comment,
    who: e.owner
  });
  if (!r.ok || !r.data || !r.data.caseId) return null;
  const d = r.data;
  const st = statusOf(d.status);
  return {
    event: e,
    score: d.score,
    status: st.status,
    code: st.code,
    signals: (d.reasons || []).map((x) => ({ id: x.id, w: x.weight, title: x.title, hint: 'Риск-сервис · +' + x.weight })),
    caseId: d.caseId,
    source: 'live'
  };
}

/** Ответ клиента по удержанию. true — бэкенд принял. */
export async function fraudAnswer(caseId: string, answer: 'me' | 'not_me'): Promise<boolean> {
  const r = await request('POST', '/fraud/' + encodeURIComponent(caseId) + '/answer', { answer });
  return r.ok;
}

/** Чат через модель на бэкенде. null — бэкенд не ответил. */
export async function chatRemote(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<{ text: string; source: string; tag?: string; offer?: ChatOfferDTO } | null> {
  const r = await request<{ content?: string; text?: string; source?: string; tag?: string; offer?: ChatOfferDTO }>('POST', '/chat', { messages, personaId: store.personaId() });
  const raw = r.ok && r.data ? r.data.text || r.data.content : '';
  if (!raw || typeof raw !== 'string') return null;
  // В пузыре нет markdown: снимаем ** и маркеры списков.
  const text = raw.replace(/\*\*/g, '').replace(/^\s*[*-]\s+/gm, '• ').trim();
  const result: { text: string; source: string; tag?: string; offer?: ChatOfferDTO } = { text, source: r.data.source || 'бэкенд' };
  if (r.data.tag) result.tag = r.data.tag;
  if (r.data.offer) result.offer = r.data.offer;
  return result;
}

/** Сброс демо на бэкенде (балансы и ленты к начальным). */
export async function resetRemote(): Promise<void> {
  await request('POST', '/demo/reset', {});
}

// ── настройки консьержа (M-08, M-10) ──────────────────────────────

/** Согласие, подсказки, темы, скрытые и лимит → бэкенд: его детектор решает по ним. */
export async function pushSettings(): Promise<boolean> {
  const r = store.raw();
  const res = await request('POST', '/settings', {
    consent: r.consent,
    hintsOn: r.hintsOn,
    categoriesOff: r.categoriesOff,
    hidden: r.hidden.map((h) => h.key),
    weeklyLimit: r.weeklyLimit
  });
  return res.ok;
}

// ── конвейер решения: /events → /refine → /runs/{id}/confirm ──────

interface RunDTO {
  id: string;
  decision: { kind: string; category?: string; key: string; reason: string; facts: { label: string; value: string; source: string; ok: boolean }[] };
  services?: Service[];
  selected?: string[];
  forecast?: Forecast;
  tools: { name: string; input: string; output: string; ms: number }[];
  version: number;
  total: number;
  source: string;
  ms: number;
}

export interface RemoteRun {
  runId: string;
  decision: Decision;
  services: Service[];
  selected: string[];
  forecast: Forecast | null;
  tools: ToolCall[];
  total: number;
  version: number;
  source: 'live' | 'demo';
  ms: number;
}

const SOURCES: Source[] = ['operation', 'receipt', 'catalog', 'account', 'payroll', 'calendar'];

function toDecision(d: RunDTO['decision']): Decision {
  const facts = (d.facts || []).map((f) => ({ label: f.label, value: f.value, ok: !!f.ok, source: (SOURCES.indexOf(f.source as Source) >= 0 ? f.source : 'operation') as Source }));
  const category: Category | null = d.category === 'travel' || d.category === 'cashgap' ? d.category : null;
  if (d.kind === 'show' && category) return { kind: 'show', category, key: d.key, reason: d.reason, facts };
  return { kind: 'skip', category, key: d.key, reason: d.reason, facts };
}

export function toRemoteRun(d: RunDTO): RemoteRun {
  return {
    runId: d.id,
    decision: toDecision(d.decision),
    services: d.services || [],
    selected: d.selected || [],
    forecast: d.forecast || null,
    tools: (d.tools || []).map((t) => ({ name: t.name, input: t.input, output: t.output, ms: t.ms })),
    total: d.total,
    version: d.version || 1,
    source: d.source === 'live' ? 'live' : 'demo',
    ms: d.ms
  };
}

/** Сырые факты платежа → решение бэкенда. Готовый ответ в событии не передаём (B-07). */
export async function eventRemote(e: PaymentEvent, personaId: string): Promise<RemoteRun | null> {
  await pushSettings();
  const body: any = { opId: e.id, persona: personaId, mode: e.mode, merchant: e.merchant, mcc: e.mcc, amount: e.amount, currency: e.currency };
  if (e.receipt) body.receipt = e.receipt;
  if (e.balanceAfter !== undefined) body.balanceAfter = e.balanceAfter;
  if (e.payroll) body.payroll = e.payroll;
  if (e.expectedIncome) body.expectedIncome = e.expectedIncome;
  const r = await request<RunDTO>('POST', '/events', body);
  if (!r.ok || !r.data || !r.data.id || !r.data.decision) return null;
  return toRemoteRun(r.data);
}

export interface RemoteRefine {
  r: Refine;
  version: number;
  total: number;
  source: 'live' | 'demo';
}

export async function refineRemote(runId: string, text: string, selected: string[]): Promise<RemoteRefine | null> {
  const r = await request<{ action: string; selected: string[]; total: number; note?: string; question?: string; version: number; source: string }>('POST', '/refine', { runId, text, selected });
  if (!r.ok || !r.data) return null;
  const d = r.data;
  const source = d.source === 'live' ? 'live' : 'demo';
  if (d.action === 'clarify') return { r: { kind: 'clarify', question: d.question || 'Уточните, что убрать?' }, version: d.version, total: d.total, source };
  return { r: { kind: 'apply', selected: d.selected || [], note: d.note || 'Состав обновлён' }, version: d.version, total: d.total, source };
}

export interface RemoteConfirm {
  receiptNo: string;
  note: string;
  repeat: boolean;
  total: number;
}

/** Подтверждение привязано к версии пакета; повтор возвращает прежнюю квитанцию. */
export async function confirmRemote(runId: string, version: number, orderId?: string): Promise<RemoteConfirm | null> {
  const body: any = { version };
  if (orderId) body.orderId = orderId;
  const r = await request<{ receiptNo: string; note: string; repeat: boolean; total: number }>('POST', '/runs/' + encodeURIComponent(runId) + '/confirm', body);
  if (!r.ok || !r.data || !r.data.receiptNo) return null;
  return { receiptNo: r.data.receiptNo, note: r.data.note || '', repeat: !!r.data.repeat, total: r.data.total };
}

/** Журнал прогона с бэкенда для X-Ray. */
export async function runRemote(runId: string): Promise<RemoteRun | null> {
  const r = await request<RunDTO>('GET', '/runs/' + encodeURIComponent(runId));
  if (!r.ok || !r.data || !r.data.decision) return null;
  return toRemoteRun(r.data);
}

// ── правила, история, метрики ─────────────────────────────────────

interface RuleDTO {
  id: string;
  text: string;
  what: string;
  limit: number;
  when: string;
  on: boolean;
}

export async function rulesRemote(): Promise<Rule[] | null> {
  const r = await request<{ rules: RuleDTO[] }>('GET', '/rules');
  if (!r.ok || !r.data || !r.data.rules) return null;
  return r.data.rules.map((x) => ({ id: x.id, text: x.text, what: x.what, limit: x.limit, when: x.when, on: x.on !== false }));
}

export async function addRuleRemote(rule: Rule): Promise<boolean> {
  const r = await request('POST', '/rules', { text: rule.text, what: rule.what, limit: rule.limit, when: rule.when });
  return r.ok;
}

export async function historyRemote(): Promise<HistoryItem[] | null> {
  const r = await request<{ history: { id: string; at: string; mode: string; kind: string; title: string; lines: string[]; amount: number }[] }>('GET', '/history');
  if (!r.ok || !r.data || !r.data.history) return null;
  const kinds: HistoryItem['kind'][] = ['done', 'hidden', 'skipped', 'reminder', 'agent'];
  return r.data.history
    .filter((h) => kinds.indexOf(h.kind as HistoryItem['kind']) >= 0)
    .map((h) => ({ id: 'srv-' + h.id, at: h.at, mode: h.mode === 'b2b' ? 'b2b' : 'b2c', kind: h.kind as HistoryItem['kind'], title: h.title, lines: h.lines || [], amount: Math.abs(h.amount || 0) }));
}

export interface PilotMetrics {
  shown: number;
  accepted: number;
  hidden: number;
  skipped: number;
  reminders: number;
  warnings: number;
}

export async function metricsRemote(): Promise<PilotMetrics | null> {
  const r = await request<PilotMetrics>('GET', '/metrics');
  if (!r.ok || !r.data || typeof r.data.shown !== 'number') return null;
  return r.data;
}

// ── профиль клиента, подарки, «потяну ли» ─────────────────────────

export interface ProfileCategory {
  category: string;
  label: string;
  total: number;
  count: number;
  share: number;
}

export interface ClientProfile {
  opsCount: number;
  spendTotal: number;
  incomeTotal: number;
  avgDaySpend: number;
  avgTransfer: number;
  categories: ProfileCategory[];
  recipients: { name: string; count: number; total: number; avg: number }[];
  inflows: { source: string; amount: number; cadenceDays: number; nextAt: string; confidence: string }[];
}

export async function profileRemote(): Promise<ClientProfile | null> {
  const r = await request<ClientProfile>('GET', '/profile');
  if (!r.ok || !r.data || !Array.isArray(r.data.categories)) return null;
  return { ...r.data, recipients: r.data.recipients || [], inflows: r.data.inflows || [] };
}

export interface GiftRecord {
  id: string;
  person: string;
  occasion: string;
  amount: number;
  date: string;
  note?: string;
}

export async function giftsRemote(q?: string): Promise<GiftRecord[] | null> {
  const r = await request<{ gifts: GiftRecord[] }>('GET', '/api/gifts' + (q ? '?q=' + encodeURIComponent(q) : ''));
  if (!r.ok || !r.data || !r.data.gifts) return null;
  return r.data.gifts;
}

export async function addGiftRemote(g: { person: string; occasion: string; amount: number; note?: string }): Promise<GiftRecord | null> {
  const r = await request<GiftRecord>('POST', '/api/gifts', g);
  return r.ok && r.data ? r.data : null;
}

export interface Affordability {
  monthlyPayment: number;
  monthlySurplus: number;
  postPaymentBuffer: number;
  zone: 'green' | 'yellow' | 'red';
  verdict: string;
}

export async function affordRemote(title: string, price: number, downPayment: number, months: number): Promise<Affordability | null> {
  const r = await request<Affordability>('POST', '/api/affordability', { personaId: store.personaId(), title, price, downPayment, months });
  if (!r.ok || !r.data || !r.data.zone) return null;
  return r.data;
}

// ── персональные пуши: бэкенд строит их из собранных данных клиента ──

export interface PushMessage {
  id: string;
  kind: 'transaction' | 'interest' | 'reminder';
  rule: string;
  title: string;
  body: string;
  /** Цифры из данных клиента, на которых построен пуш. */
  evidence: string[];
  source: string;
  target: 'home' | 'chat' | 'money' | 'family' | 'afford' | 'services';
  cta: string;
  priority: number;
  createdAt: string;
  readAt?: string;
  openedAt?: string;
}

export interface PushInbox {
  pushes: PushMessage[];
  unread: number;
  /** Почему новых нет: нет согласия, подсказки выключены. */
  reason: string;
}

export async function pushesRemote(): Promise<PushInbox | null> {
  const r = await request<{ pushes?: PushMessage[]; unread?: number; reason?: string }>('GET', '/pushes');
  // Старый бэкенд отвечает на неизвестный путь заглушкой с 200 — проверяем форму.
  if (!r.ok || !r.data || !Array.isArray(r.data.pushes)) return null;
  const pushes = r.data.pushes.filter((p) => p && p.id && p.title && Array.isArray(p.evidence) && p.evidence.length > 0);
  return { pushes, unread: pushes.filter((p) => !p.readAt).length, reason: r.data.reason || '' };
}

export async function pushMark(id: string, action: 'read' | 'open'): Promise<boolean> {
  const r = await request('POST', '/pushes/' + encodeURIComponent(id) + '/' + action, {});
  return r.ok;
}

/** Экран мини-приложения для пуша. */
export function pushUrl(target: PushMessage['target']): string {
  const map: Record<string, string> = {
    chat: '/concierge/pages/chat/index',
    money: '/concierge/pages/money/index',
    family: '/concierge/pages/family/index?tab=1',
    afford: '/concierge/pages/afford/index',
    services: '/concierge/pages/services/index'
  };
  return map[target] || '';
}
