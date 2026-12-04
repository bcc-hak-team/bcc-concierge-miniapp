// Клиент бэкенда консьержа (bcc-concierge-api). Ответ не пришёл за
// env.conciergeTimeoutMs или пришла ошибка — вызывающий код откатывается на
// правила на телефоне. Клиент определяется заголовком X-Demo-Persona.
// Ключей и секретов здесь нет: модель вызывает бэкенд.

import { env } from '@shared/api/env';
import { store } from './store';

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  /** Текст ошибки с бэкенда ({error} или {message}) либо причина отказа сети. */
  error: string;
}

/** Бэкенд включён: адрес задан и тумблер «Данные с бэкенда» не выключен. */
export function backendOn(): boolean {
  return !!env.conciergeApiUrl && store.backend();
}

const SID_KEY = 'concierge.sid';

function sid(): string {
  try {
    const got = my.getStorageSync({ key: SID_KEY }) as { data?: string } | undefined;
    if (got && got.data) return got.data;
  } catch (e) {
    /* хранилище недоступно — новая сессия */
  }
  const s = 'u' + Math.random().toString(36).slice(2, 12);
  try {
    my.setStorageSync({ key: SID_KEY, data: s });
  } catch (e) {
    /* не сохранили — не страшно */
  }
  return s;
}

function errorOf(data: any, fallback: string): string {
  if (data && typeof data.error === 'string' && data.error) return data.error;
  if (data && typeof data.message === 'string' && data.message) return data.message;
  return fallback;
}

export function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs?: number): Promise<ApiResult<T>> {
  if (!backendOn()) return Promise.resolve({ ok: false, status: 0, data: null, error: 'backend-off' });
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: ApiResult<T>) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    const ms = timeoutMs || env.conciergeTimeoutMs;
    const timer = setTimeout(() => done({ ok: false, status: 0, data: null, error: 'timeout' }), ms);
    try {
      my.request({
        url: env.conciergeApiUrl + path,
        method,
        headers: { 'Content-Type': 'application/json', 'X-Demo-Persona': store.personaId(), 'X-Session-Id': sid() },
        data: body === undefined ? undefined : JSON.stringify(body),
        dataType: 'json',
        timeout: ms,
        success: (r: any) => {
          clearTimeout(timer);
          const ok = r.status >= 200 && r.status < 300;
          done({ ok, status: r.status, data: ok ? (r.data as T) : null, error: ok ? '' : errorOf(r.data, 'HTTP ' + r.status) });
        },
        fail: (e: any) => {
          clearTimeout(timer);
          done({ ok: false, status: (e && e.status) || 0, data: null, error: errorOf(e && e.data, 'network') });
        }
      } as any);
    } catch (e) {
      clearTimeout(timer);
      done({ ok: false, status: 0, data: null, error: 'request-failed' });
    }
  });
}

/** Прогрев: бесплатный Render засыпает, первый ответ — до 45 с. */
export function warmUp(): void {
  request('GET', '/health', undefined, 45000);
}
