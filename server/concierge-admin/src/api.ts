// Клиент админки: только чтение /admin/* бэкенда консьержа (server/concierge-fastapi).
// Адрес и токен хранятся в браузере ведущего; в репозитории токена нет.

const KEY_URL = 'concierge-admin:url';
const KEY_TOKEN = 'concierge-admin:token';

export function apiUrl(): string {
  return localStorage.getItem(KEY_URL) || import.meta.env.VITE_API_URL || 'http://localhost:8787';
}

export function apiToken(): string {
  return localStorage.getItem(KEY_TOKEN) || '';
}

export function saveConnection(url: string, token: string): void {
  localStorage.setItem(KEY_URL, url.trim().replace(/\/+$/, ''));
  if (token.trim()) localStorage.setItem(KEY_TOKEN, token.trim());
  else localStorage.removeItem(KEY_TOKEN);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function get<T>(path: string): Promise<T> {
  const headers: Record<string, string> = {};
  const token = apiToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  let r: Response;
  try {
    r = await fetch(apiUrl() + path, { headers });
  } catch {
    throw new ApiError(0, 'network', 'Бэкенд не отвечает: ' + apiUrl());
  }
  const body = await r.json().catch(() => null);
  if (!r.ok || !body || body.ok === false) {
    const e = body && body.error ? body.error : { code: 'http_' + r.status, message: 'Ошибка ' + r.status };
    throw new ApiError(r.status, e.code, e.message);
  }
  return body as T;
}

// ── типы ответов ──

export interface Overview {
  sessions: number;
  personas: Record<string, number>;
  events: number;
  shown: number;
  skipped: number;
  travel: { shown: number; accepted: number; hidden: number; accept_rate: number; hide_rate: number; revenue_client: number; revenue_bank_model: number };
  cashgap: { warnings: number; reminders: number; action_rate: number };
  refines: { total: number; live: number; rules: number; avg_live_ms: number };
  risk: { checked: number; held: number; released: number; cancelled: number };
  decision_ms_p50: number;
  skip_reasons: { reason: string; count: number }[];
  note: string;
}

export interface SessionRow {
  id: string;
  persona_id: string;
  lang: string;
  created_at: string;
  updated_at: string;
  moments: number;
  messages: number;
  risk: number;
  balance: number | null;
  balance_text: string;
}

export interface MomentRow {
  id: string;
  op_id: string;
  session_id: string;
  persona_id: string;
  mode: string;
  category: string | null;
  kind: 'show' | 'skip';
  reason: string;
  missing: string[];
  status: string;
  version: number;
  total: number;
  refines: number;
  refine_live: number;
  result_code: string | null;
  ms: number;
  created_at: string;
}

export interface Fact {
  label: string;
  value: string;
  source: string;
  source_label: string;
  ok: boolean;
}

export interface Considered {
  id: string;
  label: string;
  owner: string;
  price: number | null;
  status: 'offer' | 'optional' | 'skip';
  reason: string;
}

export interface MomentFull {
  id: string;
  op_id: string;
  session_id: string;
  persona_id: string;
  mode: string;
  status: string;
  version: number;
  event: Record<string, any>;
  decision: { kind: string; category: string | null; reason: string; facts: Fact[]; missing: string[]; considered?: Considered[] };
  services: { id: string; title: string; price: number; price_text: string; checked: boolean; optional: boolean }[];
  total_text: string;
  forecast_view?: { balance_text: string; expected_text: string; payroll_text: string; after_text: string; deficit_text: string; warning: boolean };
  tools: { name: string; input: unknown; output: unknown; ms: number }[];
  steps: { id: string; title: string; detail: string; ms: number }[];
  refines: { text: string; result: string; source: string; ms: number; why: string; version_before?: number; version?: number; total?: number }[];
  result: { code: string; title: string; lines: string[]; total_text: string } | null;
  economics?: { client_total_text: string; bank_income_text: string; assumptions: string[] };
  ms: number;
  created_at: string;
  source: { decision: string; refine: string | null };
}

export interface RiskCase {
  case_id: string;
  status: string;
  score: number;
  signals: { id: string; weight: number; title: string }[];
  event: Record<string, any>;
  held: boolean;
  source: string;
  session_id?: string;
  persona_id?: string;
  created_at: string;
}

export interface SessionDetail {
  session: { id: string; persona_id: string; lang: string; created_at: string; updated_at: string };
  accounts: { id: string; name: string; balance: number; balance_text: string; kind: string; kind_label: string; last4?: string; currency: string }[];
  transactions: { id: string; title: string; subtitle: string; amount: number; amount_text: string; date?: string; at: string; category_label?: string }[];
  moments: MomentRow[];
  risk: RiskCase[];
  messages: { role: string; content: string; at: string }[];
  metrics: Record<string, number | string>;
}

export interface Evals {
  total: number;
  passed: number;
  accuracy: number;
  ms: number;
  cases: { id: string; title: string; expect: string; got: string; ok: boolean; reason: string; missing: string[] }[];
}

// ── форматирование ──

export const money = (n: number | null | undefined): string =>
  n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU').format(n) + ' ₸';

export const pct = (x: number): string => Math.round(x * 100) + '%';

export const time = (iso: string): string => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export const PERSONA: Record<string, string> = { aigerim: 'Айгерим · физлицо', coffee: 'Кофейня · ИП' };
export const persona = (id: string): string => PERSONA[id] || id;
