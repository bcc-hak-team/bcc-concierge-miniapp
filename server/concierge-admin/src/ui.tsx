import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { get } from './api';

/** Загрузка с повтором: refreshKey из шапки перезапрашивает все экраны. */
export function useApi<T>(path: string | null, refreshKey: number): { data: T | null; error: string; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    get<T>(path)
      .then((d) => { if (alive) { setData(d); setError(''); } })
      .catch((e: Error) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [path, refreshKey, n]);
  return { data, error, loading, reload };
}

export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
    </div>
  );
}

export function Card({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head"><h3>{title}</h3>{extra}</header>
      {children}
    </section>
  );
}

const TONE: Record<string, string> = {
  show: 'blue', skip: 'gray', shown: 'blue', confirmed: 'green', cancelled: 'red', skipped: 'gray',
  live: 'violet', rules: 'gray', llm: 'violet', offer: 'green', optional: 'blue',
  ALLOW: 'green', STEP_UP: 'amber', ON_HOLD: 'amber', RELEASED_BY_CLIENT: 'green', CANCELLED_CARD_LOCKED: 'red',
  travel: 'blue', cashgap: 'amber', ok: 'green', fail: 'red'
};

const LABEL: Record<string, string> = {
  show: 'показали', skip: 'не показали', shown: 'показана', confirmed: 'оформлено', cancelled: 'скрыта', skipped: 'пропуск',
  live: 'GPT', rules: 'правила', offer: 'в карточке', optional: 'по желанию',
  ALLOW: 'пропущен', STEP_UP: 'доп. проверка', ON_HOLD: 'удержан', RELEASED_BY_CLIENT: 'клиент: «это я»', CANCELLED_CARD_LOCKED: 'отменён, карта заблокирована',
  travel: 'поездка', cashgap: 'кассовый разрыв', b2c: 'физлицо', b2b: 'бизнес'
};

export const label = (v: string | null | undefined): string => (v ? LABEL[v] || v : '—');

export function Badge({ v, text }: { v: string | null | undefined; text?: string }) {
  if (!v) return <span className="muted">—</span>;
  return <span className={'badge tone-' + (TONE[v] || 'gray')}>{text || label(v)}</span>;
}

export function State({ loading, error, empty }: { loading?: boolean; error?: string; empty?: boolean }) {
  if (error) return <div className="state error">{error}</div>;
  if (loading) return <div className="state">Загрузка…</div>;
  if (empty) return <div className="state">Пока пусто. Пройдите сценарий в мини-приложении — данные появятся здесь.</div>;
  return null;
}

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [onClose]);
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>{title}</h2>
          <button className="btn ghost" onClick={onClose} aria-label="Закрыть">✕</button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function Json({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}

export function Bar({ value, max }: { value: number; max: number }) {
  const w = max ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return <div className="bar"><div className="bar-fill" style={{ width: w + '%' }} /></div>;
}
