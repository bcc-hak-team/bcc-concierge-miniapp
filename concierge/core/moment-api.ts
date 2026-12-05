// AI-момент на бэкенде (server/concierge-fastapi, /moments): событие → решение
// детектора → карточка → уточнение моделью → подтверждение по версии пакета.
// Телефон и «Под капотом» показывают одно и то же решение бэкенда (X-01).
// Любой отказ сети — null: главная продолжает на локальном конвейере (G-06, demo).

import { call, isOnline, sessionId } from './backend';
import { store } from './store';
import type { Decision, Forecast, PaymentEvent, Service, Source, Category } from './engine';
import type { ToolCall } from './store';
import type { Outcome, StepLog } from './pipeline';

const SOURCES: Source[] = ['operation', 'receipt', 'catalog', 'account', 'payroll', 'calendar', 'history'];
/** Ответ модели на уточнение может думать до ~8 с; дольше — правила на бэкенде. */
const MOMENT_TIMEOUT_MS = 12000;

interface FactDTO {
  label: string;
  value: string;
  source: string;
  ok: boolean;
}

/** Кандидат по событию: в карточке, по желанию или пропущен — с причиной (X-Ray). */
export interface Considered {
  id: string;
  label: string;
  owner: string;
  price: number | null;
  status: 'offer' | 'optional' | 'skip';
  reason: string;
}

/** Цена пакета для клиента и модельный доход банка — разные числа; доход только с допущениями. */
export interface Economics {
  client_total: number;
  client_total_text: string;
  bank_income: number;
  bank_income_text: string;
  assumptions: string[];
}

export interface MomentDTO {
  id: string;
  op_id: string;
  mode: string;
  status: string;
  version: number;
  event: PaymentEvent & { balance_after?: number; expected_income?: number };
  decision: { kind: string; category: string | null; key: string; reason: string; facts: FactDTO[]; missing: string[]; considered?: Considered[] };
  services: { id: string; title: string; price: number; note: string; optional: boolean; checked: boolean }[];
  selected: string[];
  total: number;
  forecast: Forecast | null;
  forecast_view?: { balance_text: string; expected_text: string; payroll_text: string; after_text: string; deficit_text: string; warning: boolean };
  tools: { name: string; input: unknown; output: unknown; ms: number }[];
  steps: { id: string; title: string; detail: string; ms: number }[];
  refines: { text: string; result: string; source: string; ms: number; why: string }[];
  result: MomentResult | null;
  ms: number;
  source: { decision: string; refine: string | null };
  economics?: Economics;
}

export interface MomentResult {
  kind: 'package' | 'reminder';
  code: string;
  title: string;
  lines: string[];
  total: number;
  total_text: string;
  balance_after_text?: string;
}

export function toDecision(d: MomentDTO['decision']): Decision {
  const facts = (d.facts || []).map((f) => ({ label: f.label, value: f.value, ok: !!f.ok, source: (SOURCES.indexOf(f.source as Source) >= 0 ? f.source : 'operation') as Source }));
  const category: Category | null = d.category === 'travel' || d.category === 'cashgap' ? d.category : null;
  if (d.kind === 'show' && category) return { kind: 'show', category, key: d.key, reason: d.reason, facts };
  return { kind: 'skip', category, key: d.key, reason: d.reason, facts };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : JSON.stringify(v);
}

export function toTools(m: MomentDTO): ToolCall[] {
  return (m.tools || []).map((t) => ({ name: t.name, input: str(t.input), output: str(t.output), ms: t.ms }));
}

export function toServices(m: MomentDTO): Service[] {
  return (m.services || []).map((s) => {
    const x: Service = { id: s.id, title: s.title, price: s.price, note: s.note };
    if (s.optional) x.optional = true;
    return x;
  });
}

/** Ответ бэкенда в форме локального Outcome — главная рисует его тем же кодом. */
export function toOutcome(m: MomentDTO, e: PaymentEvent): Outcome {
  const steps: StepLog[] = (m.steps || []).map((s) => ({ id: s.id, title: s.title, detail: s.detail, ms: s.ms }));
  return { event: e, decision: toDecision(m.decision), services: toServices(m), selected: m.selected.slice(), forecast: m.forecast, tools: toTools(m), steps, ms: m.ms };
}

function prefsBody() {
  const p = store.prefs();
  return { consent: p.consent, hints_on: p.hintsOn, categories_off: p.categoriesOff, hidden: p.hidden, weekly_limit: p.weeklyLimit, shown_this_week: p.shownThisWeek };
}

/** Тестовый платёж и решение бэкенда. Сумму, остаток, ведомость и каталог бэкенд берёт из своих данных. */
export async function createMoment(personaId: string, e: PaymentEvent): Promise<MomentDTO | null> {
  if (!isOnline()) return null;
  const body: Record<string, unknown> = { session_id: sessionId(personaId), op_id: e.id, merchant: e.merchant, mcc: e.mcc, amount: e.amount, currency: e.currency, prefs: prefsBody() };
  if (e.receipt) body.receipt = e.receipt;
  if (e.expectedIncome) body.expected_income = e.expectedIncome;
  const r = await call<{ moment: MomentDTO }>('POST', '/moments', body, MOMENT_TIMEOUT_MS);
  return r.ok && r.data ? r.data.moment : null;
}

export interface RefineOut {
  action: 'apply' | 'clarify';
  note: string;
  question: string;
  source: 'live' | 'rules';
  why: string;
  moment: MomentDTO;
}

/** null — сеть; { error } — бэкенд отказал (например, устаревшая версия). */
export async function refineMoment(personaId: string, id: string, text: string, version: number): Promise<RefineOut | { error: string } | null> {
  const r = await call<{ refine: { action: string; note?: string; question?: string; source: string; why: string }; moment: MomentDTO }>(
    'POST', '/moments/' + encodeURIComponent(id) + '/refine', { session_id: sessionId(personaId), text, version }, MOMENT_TIMEOUT_MS);
  if (!r.ok || !r.data) return r.code === 'network' ? null : { error: r.message };
  const f = r.data.refine;
  return { action: f.action === 'clarify' ? 'clarify' : 'apply', note: f.note || '', question: f.question || '', source: f.source === 'live' ? 'live' : 'rules', why: f.why || '', moment: r.data.moment };
}

export async function selectMoment(personaId: string, id: string, selected: string[], version: number): Promise<MomentDTO | null> {
  const r = await call<{ moment: MomentDTO }>('POST', '/moments/' + encodeURIComponent(id) + '/select', { session_id: sessionId(personaId), selected, version });
  return r.ok && r.data ? r.data.moment : null;
}

export async function expectedMoment(personaId: string, id: string, amount: number): Promise<MomentDTO | null> {
  const r = await call<{ moment: MomentDTO }>('POST', '/moments/' + encodeURIComponent(id) + '/expected', { session_id: sessionId(personaId), amount });
  return r.ok && r.data ? r.data.moment : null;
}

export async function confirmMoment(personaId: string, id: string, version: number): Promise<{ result: MomentResult; repeat: boolean } | { error: string } | null> {
  const r = await call<{ result: MomentResult; repeat: boolean }>('POST', '/moments/' + encodeURIComponent(id) + '/confirm', { session_id: sessionId(personaId), version }, MOMENT_TIMEOUT_MS);
  if (!r.ok || !r.data) return r.code === 'network' ? null : { error: r.message };
  return { result: r.data.result, repeat: !!r.data.repeat };
}

export async function cancelMoment(personaId: string, id: string): Promise<boolean> {
  const r = await call('POST', '/moments/' + encodeURIComponent(id) + '/cancel', { session_id: sessionId(personaId) });
  return r.ok;
}

export async function getMoment(personaId: string, id: string): Promise<MomentDTO | null> {
  const r = await call<{ moment: MomentDTO }>('GET', '/moments/' + encodeURIComponent(id) + '?session_id=' + encodeURIComponent(sessionId(personaId)));
  return r.ok && r.data ? r.data.moment : null;
}
