import type { Evals as E } from '../api';
import { pct } from '../api';
import { Badge, Kpi, State, label, useApi } from '../ui';

export default function Evals({ refreshKey }: { refreshKey: number }) {
  const { data, error, loading } = useApi<E>('/admin/evals', refreshKey);
  if (!data) return <State loading={loading} error={error} />;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi label="Точность детектора" value={pct(data.accuracy)} sub={data.passed + ' из ' + data.total + ' кейсов'} />
        <Kpi label="Время прогона" value={data.ms + ' мс'} sub="evals/cases.json, без модели" />
      </div>
      <table className="tbl">
        <thead><tr><th>#</th><th>Кейс</th><th>Ожидали</th><th>Получили</th><th>Причина</th><th /></tr></thead>
        <tbody>
          {data.cases.map((c) => (
            <tr key={c.id} className={c.ok ? '' : 'fail'}>
              <td className="mono">{c.id}</td>
              <td>{c.title}</td>
              <td>{label(c.expect)}</td>
              <td>{label(c.got)}</td>
              <td>{c.reason}{c.missing.length ? <div className="muted small">нет: {c.missing.join(', ')}</div> : null}</td>
              <td><Badge v={c.ok ? 'ok' : 'fail'} text={c.ok ? 'OK' : 'FAIL'} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
