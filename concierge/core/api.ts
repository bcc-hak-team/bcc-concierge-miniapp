/** Offline-only API boundary kept for the local adapter signatures. */
export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string;
}

/** This build intentionally has no concierge backend. */
export function backendOn(): boolean {
  return false;
}

/** Requests resolve locally as unavailable; no fetch, socket, or platform request is made. */
export function request<T>(_method: 'GET' | 'POST', _path: string, _body?: unknown, _timeoutMs?: number): Promise<ApiResult<T>> {
  return Promise.resolve({ ok: false, status: 0, data: null, error: 'offline-demo' });
}

export function warmUp(): void {
  // The local demo has no service to warm up.
}
