// Связка консьержа с бэкендом: данные банка, переводы, антифрод, чат.
// Каждая функция при отказе бэкенда возвращает null — экран остаётся на
// правилах и демо-данных телефона. Суммы с бэкенда приходят в тенге.

import { request } from './api';
import { store } from './store';
import type { Account, AccountKind, Move } from './accounts';
import type { FeedOp } from './data';
import type { FraudCase, FraudStatus } from './fraud';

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

export function toAccount(a: BankAccountDTO): Account {
  const acc: Account = { id: a.id, kind: kindOf(a.kind), name: a.name, last: a.last4, brand: a.brand, balance: a.balance, tone: toneOf(a) };
  if (a.rate) acc.rate = a.rate;
  return acc;
}

export function toFeedOp(o: BankOperationDTO): FeedOp {
  const title = o.title || 'Операция';
  return { id: o.id, title, subtitle: o.subtitle || '', amount: o.amount, icon: o.amount > 0 && /зарплат|зачисл/i.test(title) ? '₸' : title.charAt(0).toUpperCase() };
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
  store.setRemote(personaId, acc.data.accounts.map(toAccount), feed);
  return true;
}

export interface TransferOutcome {
  ok: boolean;
  /** Пусто — бэкенд не ответил, вызывающий переводит на телефоне. */
  error: string;
  source: 'live' | 'demo';
}

/** Между своими счетами: preview → confirm (деньги двигаются только во втором). */
export async function moveRemote(personaId: string, m: Move): Promise<TransferOutcome | null> {
  const pre = await request<{ previewId: string }>('POST', '/transfers/preview', { fromId: m.fromId, toId: m.toId, amount: m.amount });
  if (!pre.ok) return pre.status >= 400 && pre.status < 500 ? { ok: false, error: pre.error, source: 'live' } : null;
  if (!pre.data || !pre.data.previewId) return null;
  const key = pre.data.previewId + ':' + Date.now().toString(36);
  const conf = await request<{ accounts?: BankAccountDTO[]; operations?: BankOperationDTO[] }>('POST', '/transfers/confirm', { previewId: pre.data.previewId, idempotencyKey: key });
  if (!conf.ok) return conf.status >= 400 && conf.status < 500 ? { ok: false, error: conf.error, source: 'live' } : null;
  await syncBank(personaId);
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
export async function chatRemote(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<{ text: string; source: string } | null> {
  const r = await request<{ content?: string; source?: string }>('POST', '/chat', { messages, personaId: store.personaId() });
  if (!r.ok || !r.data || typeof r.data.content !== 'string' || !r.data.content) return null;
  // В пузыре нет markdown: снимаем ** и маркеры списков.
  const text = r.data.content.replace(/\*\*/g, '').replace(/^\s*[*-]\s+/gm, '• ').trim();
  return { text, source: r.data.source || 'бэкенд' };
}

/** Сброс демо на бэкенде (балансы и ленты к начальным). */
export async function resetRemote(): Promise<void> {
  await request('POST', '/demo/reset', {});
}
