// Клиент бэкенда консьержа (server/concierge-fastapi).
//
// Бэкенд необязателен. При старте — короткая проверка /health; не ответил —
// приложение остаётся офлайн на демо-данных телефона, как раньше. Ответил —
// счета и лента профиля берутся с бэкенда (store.setRemote), чат отвечает
// моделью или правилами бэкенда, а деньги двигает только подтверждение
// черновика кнопкой (POST /drafts/{id}/confirm). Ключей здесь нет.

import type { MomentDTO } from './moment-api';
import { mtkErrors, mtkFactory } from '@bcc/mini-toolkit-query';
import { env } from '@shared/api/env';
import { device } from '@shared/api/device';
import { store } from './store';
import { personaById } from './data';
import type { FeedOp } from './data';
import { extraAccounts } from './accounts';
import type { Account, AccountKind } from './accounts';
import { plain } from './engine';
import type { ActionId, Answer, OpRow, Period, QuickRef, ReportVM } from './chat-flow';
import type { Deal, DealKind, ServiceOption } from './chat-services';

// ── транспорт ──

interface CallIn {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  timeout?: number;
}

export const conciergeCall = mtkFactory.createQuery<CallIn, any, any>((p) => ({
  name: 'concierge',
  query: {
    method: p.method,
    url: env.conciergeApiUrl + p.path,
    headers: { 'Content-Type': 'application/json' },
    data: p.body,
    timeout: p.timeout || env.conciergeTimeoutMs
  },
  transformResponse: (r) => r.data
}));

export interface CallResult<T> {
  ok: boolean;
  data: T | null;
  /** Код ошибки бэкенда (insufficient_funds, expired…) или network. */
  code: string;
  message: string;
}

/** Ответ бэкенда или его ошибка — одинаково на моке и в BCC KZ (там не-2xx приходит как error 19). */
export async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeout?: number): Promise<CallResult<T>> {
  try {
    const data = (await conciergeCall.useQuery({ method, path, body, timeout })) as T;
    return { ok: true, data, code: '', message: '' };
  } catch (e) {
    let payload: any = null;
    if (mtkErrors.isRequestFailure(e)) {
      if (e.reason === 'status' || e.reason === 'body') payload = e.data;
      else {
        const cause = e.cause as { error?: number; data?: unknown } | undefined;
        if (cause && cause.error === 19) payload = cause.data;
      }
    }
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch (x) {
        payload = null;
      }
    }
    const err = payload && payload.error ? payload.error : null;
    if (!err) console.warn('[concierge] ' + method + ' ' + path + ' недоступен', e);
    return { ok: false, data: null, code: err ? String(err.code) : 'network', message: err ? String(err.message) : 'Бэкенд недоступен' };
  }
}

/** Распознать PCM-запись через FastAPI; аудио не сохраняется на сервере. */
export async function transcribeAudio(filePath: string): Promise<string> {
  const raw = await device.upload(env.conciergeApiUrl + '/transcribe', filePath, {
    name: 'voice.pcm',
    fileType: 'audio',
    formData: { lang: store.lang() === 'kk' ? 'kk' : 'ru' }
  });
  let data: { ok?: boolean; text?: string; error?: { message?: string } };
  try {
    data = JSON.parse(raw) as typeof data;
  } catch (e) {
    throw new Error('Сервер не распознал голос. Попробуйте ещё раз.');
  }
  const text = data && typeof data.text === 'string' ? data.text.trim() : '';
  if (!data || data.ok !== true || !text) {
    throw new Error(data && data.error && data.error.message ? data.error.message : 'Не удалось распознать речь. Попробуйте ещё раз.');
  }
  return text;
}

// ── доступность ──

let online = false;
let probing: Promise<boolean> | null = null;

/** Бэкенд ответил на /health в этом запуске. */
export function isOnline(): boolean {
  return online;
}

export function probe(): Promise<boolean> {
  if (!env.conciergeApiUrl) return Promise.resolve(false);
  if (!probing) {
    probing = call<{ ok: boolean; db: boolean }>('GET', '/health', undefined, env.conciergeProbeMs).then((r) => {
      online = !!(r.ok && r.data && r.data.ok);
      if (!online) {
        probing = null; // следующий экран попробует ещё раз
        warm();
      }
      return online;
    });
  }
  return probing;
}

// Бесплатный Render засыпает: первый ответ — до ~50 с. Экран не ждёт, а будит
// бэкенд в фоне; проснулся — подписанные экраны переключаются на него сами.
const listeners: (() => void)[] = [];
let warming = false;

export function onOnline(cb: () => void): () => void {
  listeners.push(cb);
  return () => {
    const i = listeners.indexOf(cb);
    if (i >= 0) listeners.splice(i, 1);
  };
}

function warm(): void {
  if (warming || !env.conciergeApiUrl) return;
  warming = true;
  call<{ ok: boolean }>('GET', '/health', undefined, env.conciergeWarmMs).then((r) => {
    warming = false;
    if (!(r.ok && r.data && r.data.ok) || online) return;
    online = true;
    probing = Promise.resolve(true);
    listeners.slice().forEach((f) => {
      try {
        f();
      } catch (e) {
        console.error('[concierge] onOnline', e);
      }
    });
  });
}

/** Сеть пропала посреди разговора — дальше офлайн, до следующей проверки. */
function lost(code: string): void {
  if (code === 'network') {
    online = false;
    probing = null;
  }
}

// ── сессия: своя на каждый профиль, переживает перезапуск ──

const SID_KEY = 'concierge.backend.sid';
const ready: Record<string, boolean> = {};

function sid(personaId: string): string {
  let map: Record<string, string> = {};
  try {
    map = device.load<Record<string, string>>(SID_KEY) || {};
  } catch (e) {
    map = {};
  }
  if (!map[personaId]) {
    map[personaId] = 's_' + personaId + '_' + Math.random().toString(36).slice(2, 12);
    try {
      device.save(SID_KEY, map);
    } catch (e) {
      console.warn('[concierge] sid не сохранён', e);
    }
  }
  return map[personaId];
}

export function sessionId(personaId: string): string {
  return sid(personaId);
}

// ── счета и лента ──

interface AccountDTO {
  id: string;
  kind: string;
  name: string;
  last4: string;
  balance: number;
  rate: number | null;
}

interface OperationDTO {
  id: string;
  title: string;
  subtitle: string;
  amount: number;
  icon: string;
  mcc: string | null;
  at: string;
  account_id: string;
}

interface StateDTO {
  accounts: AccountDTO[];
  transactions: OperationDTO[];
}

/** Вид счёта на телефоне (цвет, платёжная система) — как у демо-данных этого профиля. */
export function toAccounts(personaId: string, list: AccountDTO[]): Account[] {
  const p = personaById(personaId);
  const looks: Record<string, Account> = {};
  extraAccounts(p.mode).forEach((a) => (looks[a.id] = a));
  return list.map((a) => {
    const look = looks[a.id];
    const kind: AccountKind = a.kind === 'deposit' || a.kind === 'account' ? a.kind : 'card';
    const acc: Account = {
      id: a.id,
      kind,
      name: a.name,
      last: a.last4,
      brand: look ? look.brand : p.mode === 'b2b' ? 'KZT' : 'VISA',
      balance: a.balance,
      tone: look ? look.tone : a.id === 'main' ? (p.mode === 'b2b' ? 'dark' : 'green') : kind === 'deposit' ? 'gold' : 'blue',
      remoteId: a.id
    };
    if (a.rate) acc.rate = a.rate;
    return acc;
  });
}

/** Лента телефона. Историю старше ленты (hist-…) чат и так достраивает сам — не дублируем. */
export function toFeed(list: OperationDTO[]): FeedOp[] {
  return list
    .filter((o) => o.id.indexOf('hist-') !== 0)
    .map((o) => {
      const op: FeedOp = { id: o.id, title: o.title, subtitle: o.subtitle, amount: o.amount, icon: o.icon || '•', at: o.at, accountId: o.account_id };
      if (o.mcc) op.mcc = o.mcc;
      return op;
    });
}

/** Свежие счета и лента с бэкенда → во все экраны через store. */
export async function sync(personaId: string): Promise<boolean> {
  const r = await call<StateDTO>('GET', '/state?session_id=' + encodeURIComponent(sid(personaId)) + '&limit=500');
  if (!r.ok || !r.data) {
    lost(r.code);
    if (r.code === 'unknown_session') ready[personaId] = false;
    return false;
  }
  store.setRemote(personaId, toAccounts(personaId, r.data.accounts), toFeed(r.data.transactions));
  return true;
}

/** Проверка, сессия и первая синхронизация профиля. false — работаем офлайн. */
export async function connect(personaId: string): Promise<boolean> {
  if (!(await probe())) return false;
  if (!ready[personaId]) {
    const r = await call('POST', '/setup', { persona: personaId, session_id: sid(personaId), lang: store.lang() === 'kk' ? 'kk' : 'ru' });
    if (!r.ok) {
      lost(r.code);
      return false;
    }
    ready[personaId] = true;
  }
  if (await sync(personaId)) return true;
  // Render may restart and lose its local SQLite DB while the app still has
  // ready=true. A missing session is recoverable: recreate it once and reload.
  if (ready[personaId]) return false;
  const setup = await call('POST', '/setup', { persona: personaId, session_id: sid(personaId), lang: store.lang() === 'kk' ? 'kk' : 'ru' });
  if (!setup.ok) {
    lost(setup.code);
    return false;
  }
  ready[personaId] = true;
  return sync(personaId);
}

/** Демо «Сброс»: бэкенд возвращает сид, телефон забывает его копию. */
export async function resetRemote(personaId: string): Promise<boolean> {
  if (!online) return false;
  const r = await call('POST', '/reset', { session_id: sid(personaId) });
  return r.ok && sync(personaId);
}

// ── чат ──

interface FollowDTO {
  action_id: string;
  label: string;
  period: string | null;
}

interface DraftDTO {
  draft_id: string;
  type: string;
  kind: string;
  title: string;
  lines: string[];
  amount: number;
  amount_text: string;
  cta: string;
  status: string;
  risk: boolean;
  risk_reasons: string[];
  result: { code?: string; balance_after?: number; balance_after_text?: string; loan_debt?: number; account_name?: string } | null;
}

interface ReplyDTO {
  text: string;
  follow: FollowDTO[];
  rows: { id: string; title: string; sub: string; amount_text: string; plus: boolean }[] | null;
  options: { id: string; kind: string; title: string; sub: string; price: number; price_text: string; badge: string }[] | null;
  deal: DraftDTO | null;
  report: {
    title: string;
    period: string;
    total_text: string;
    income_text?: string;
    categories: { id: string; name: string; amount_text: string; share: number }[];
    comparison: { total_text: string; change_pct: number; trend: string; period: string } | null;
  } | null;
  accounts: AccountDTO[] | null;
  bills: { id: string; title: string; recipient: string; amount_text: string; due_text: string; status: string }[] | null;
  blocked: { reason: string; signals: string[]; advice: string } | null;
  unknown?: boolean;
}

interface ChatDTO {
  reply: ReplyDTO;
  source: 'llm' | 'rules' | 'action';
  tools?: { name: string; ms: number; ok: boolean; source?: string }[];
  /** Чат из карточки: черновик момента после этого хода (тот же, что видит главная). */
  moment?: MomentDTO;
}

/** Ответ бэкенда в форме ответа чата телефона + то, чего у телефона нет. */
export interface RemoteAnswer extends Answer {
  source: string;
  unknown: boolean;
  /** Антифрод остановил перевод: причина и совет. */
  blocked?: string;
  accountList?: Account[];
  moment?: MomentDTO;
  /** Модель разобрала фразу (live) или сработали правила бэкенда. */
  refineSource?: string;
}

const PERIODS: Record<string, Period> = { last_30_days: 'cur', prev_30_days: 'prev' };
const TONES = ['blue', 'green', 'gold', 'red', 'gray'];

function toPeriod(p: string | null | undefined): Period {
  return (p && PERIODS[p]) || 'cur';
}

export function toBackendPeriod(p: Period): string {
  return p === 'prev' ? 'prev_30_days' : 'last_30_days';
}

const DEAL_ICON: Record<string, string> = { air: '✈', rail: 'Ж', mall: 'B', loan: '%', bill: '₸', transfer: '→', deposit: '%' };

export function toDeal(d: DraftDTO): Deal {
  const kind = (['air', 'rail', 'mall', 'loan', 'bill', 'transfer', 'deposit'].indexOf(d.kind) >= 0 ? d.kind : 'bill') as DealKind;
  return {
    kind,
    ref: d.draft_id,
    title: d.title,
    lines: d.lines,
    amount: d.amount,
    amountText: d.amount_text,
    cta: d.cta,
    merchant: d.lines[0] || d.title,
    icon: DEAL_ICON[kind] || '₸',
    draftId: d.draft_id,
    risk: d.risk
  };
}

function toReport(r: NonNullable<ReplyDTO['report']>, mode: string): ReportVM {
  const spendSide = r.title === 'Расходы';
  const top = r.categories[0];
  const cmp = r.comparison;
  return {
    title: mode === 'b2b' ? 'AI-CFO' : 'Финансовый отчёт',
    heading: r.title + ' · ' + r.total_text,
    period: r.period,
    spend: spendSide ? r.total_text : '—',
    income: spendSide ? r.income_text || '—' : r.total_text,
    change: cmp ? (cmp.trend === 'down' ? '−' : '+') + Math.abs(cmp.change_pct) + '%' : '—',
    categories: r.categories.map((c, i) => ({ id: c.id + '-' + i, icon: '•', name: c.name, amount: c.amount_text, share: c.share + '%', width: Math.max(4, c.share), tone: TONES[i % TONES.length] })),
    insight: top ? 'Больше всего — «' + top.name + '», ' + top.share + '%.' : 'Операций за период нет.',
    detail: cmp ? 'Предыдущий период (' + cmp.period + '): ' + cmp.total_text + '.' : 'Сравнение с прошлым периодом недоступно.'
  };
}

export function toAnswer(personaId: string, dto: ChatDTO): RemoteAnswer {
  const r = dto.reply;
  const p = personaById(personaId);
  const follow: QuickRef[] = (r.follow || []).map((f) => ({ id: f.action_id as ActionId, label: f.label, period: toPeriod(f.period) }));
  const a: RemoteAnswer = { text: r.text, follow, period: follow.length ? (follow[0].period as Period) : 'cur', source: dto.source, unknown: !!r.unknown };
  if (dto.moment) a.moment = dto.moment;
  const refined = (dto.tools || []).filter((t) => t.name === 'moment_refine')[0];
  if (refined && refined.source) a.refineSource = refined.source;
  let rows: OpRow[] | undefined;
  if (r.rows && r.rows.length) rows = r.rows.map((x, i) => ({ key: x.id + '-' + i, title: x.title, sub: x.sub, amount: x.amount_text, plus: x.plus }));
  if (r.bills && r.bills.length) {
    rows = r.bills.map((b, i) => ({ key: 'bill-' + b.id + '-' + i, title: b.title, sub: (b.status === 'paid' ? 'Оплачено' : 'До ' + b.due_text) + ' · ' + b.recipient, amount: b.amount_text, plus: false }));
  }
  if (rows) a.rows = rows;
  if (r.report) a.report = toReport(r.report, p.mode);
  if (r.options && r.options.length) {
    a.options = r.options.map((o) => ({ id: o.id, kind: o.kind as ServiceOption['kind'], title: o.title, sub: o.sub, price: o.price, priceText: o.price_text, badge: o.badge }));
  }
  if (r.deal) a.deal = toDeal(r.deal);
  if (r.accounts) {
    a.accounts = true;
    a.accountList = toAccounts(personaId, r.accounts);
  }
  if (r.blocked) a.blocked = r.blocked.reason + '. ' + r.blocked.advice;
  return a;
}

/** null — бэкенд не ответил, чат отвечает локально. */
export async function chat(personaId: string, message: string, momentId?: string): Promise<RemoteAnswer | null> {
  if (!online) return null;
  const body: Record<string, unknown> = { session_id: sid(personaId), message, lang: store.lang() === 'kk' ? 'kk' : 'ru' };
  if (momentId) body.moment_id = momentId;
  let r = await call<ChatDTO>('POST', '/chat', body);
  if (!r.ok && r.code === 'unknown_session' && (await connect(personaId))) r = await call<ChatDTO>('POST', '/chat', body);
  if (!r.ok || !r.data) {
    lost(r.code);
    return null;
  }
  return toAnswer(personaId, r.data);
}

/** Кнопка под ответом, плитка или выбор варианта (action_id = pick). */
export async function action(personaId: string, actionId: string, period: Period, label: string, optionId?: string): Promise<RemoteAnswer | null> {
  if (!online) return null;
  const body: Record<string, unknown> = { session_id: sid(personaId), action_id: actionId, period: toBackendPeriod(period), label };
  if (optionId) body.option_id = optionId;
  let r = await call<ChatDTO>('POST', '/action', body);
  if (!r.ok && r.code === 'unknown_session' && (await connect(personaId))) r = await call<ChatDTO>('POST', '/action', body);
  if (!r.ok || !r.data) {
    lost(r.code);
    return null;
  }
  return toAnswer(personaId, r.data);
}

export interface ConfirmResult {
  ok: boolean;
  code: string;
  balanceAfter: string;
  /** Новый депозит: его имя в счетах. */
  accountName: string;
  loanDebt: number | null;
  error: string;
}

/** Провести черновик. Повтор безопасен: бэкенд вернёт already. После успеха — свежие балансы. */
export async function confirmDraft(personaId: string, draftId: string, ackRisk: boolean): Promise<ConfirmResult> {
  const r = await call<{ ok: boolean; draft: DraftDTO }>('POST', '/drafts/' + encodeURIComponent(draftId) + '/confirm', { session_id: sid(personaId), ack_risk: ackRisk });
  if (!r.ok || !r.data) {
    lost(r.code);
    return { ok: false, code: '', balanceAfter: '', accountName: '', loanDebt: null, error: r.code === 'network' ? 'Нет связи с банком — деньги не списаны, попробуйте ещё раз' : r.message };
  }
  const res = r.data.draft.result || {};
  await sync(personaId);
  return {
    ok: true,
    code: res.code || '',
    balanceAfter: res.balance_after_text || (typeof res.balance_after === 'number' ? plain(res.balance_after) : ''),
    accountName: res.account_name || '',
    loanDebt: typeof res.loan_debt === 'number' ? res.loan_debt : null,
    error: ''
  };
}

// ── S-05 риск-сервис, X-03 метрики, G-08 evals ──

export interface RiskCaseDTO {
  case_id: string;
  status: 'ALLOW' | 'STEP_UP' | 'ON_HOLD' | 'RELEASED_BY_CLIENT' | 'CANCELLED_CARD_LOCKED';
  score: number;
  signals: { id: string; weight: number; title: string }[];
  held: boolean;
}

/** Перевод в риск-сервис бэкенда. null — сервис недоступен, решает симулятор телефона (demo). */
export async function riskCheck(personaId: string, e: { payee: string; channel: string; amount: number; usual: number; payeeNew: boolean; callMin: number; comment: string; newDevice: boolean; owner: string }): Promise<RiskCaseDTO | null> {
  if (!online) return null;
  const r = await call<{ case: RiskCaseDTO }>('POST', '/risk/check', {
    session_id: sid(personaId), recipient: e.payee, channel: e.channel, amount: e.amount, usual: e.usual, new_recipient: e.payeeNew,
    call_min: e.callMin, note: e.comment, new_device: e.newDevice, who: e.owner
  });
  return r.ok && r.data ? r.data.case : null;
}

/** Ответ клиента «Это я / Это не я». Статус удержания — тот, что вернул риск-сервис. */
export async function riskAnswer(personaId: string, caseId: string, answer: 'me' | 'not_me'): Promise<RiskCaseDTO | null> {
  const r = await call<{ case: RiskCaseDTO }>('POST', '/risk/' + encodeURIComponent(caseId) + '/answer', { session_id: sid(personaId), answer });
  return r.ok && r.data ? r.data.case : null;
}

export interface BackendMetrics {
  events: number;
  shown: number;
  skipped: number;
  accepted: number;
  hidden: number;
  travel_shown: number;
  warnings: number;
  reminders: number;
  risk_checked: number;
  risk_held: number;
  period: string;
}

export async function backendMetrics(personaId: string): Promise<BackendMetrics | null> {
  if (!online) return null;
  const r = await call<{ metrics: BackendMetrics }>('GET', '/metrics?session_id=' + encodeURIComponent(sid(personaId)));
  return r.ok && r.data ? r.data.metrics : null;
}

export async function backendEvals(): Promise<{ total: number; passed: number; ms: number } | null> {
  if (!online) return null;
  const r = await call<{ total: number; passed: number; ms: number }>('GET', '/evals');
  return r.ok && r.data ? r.data : null;
}
