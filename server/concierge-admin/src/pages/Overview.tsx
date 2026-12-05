import type { Overview as O } from '../api';
import { money, pct, persona } from '../api';
import { Bar, Card, Kpi, State, useApi } from '../ui';

export default function Overview({ refreshKey }: { refreshKey: number }) {
  const { data, error, loading } = useApi<O>('/admin/overview', refreshKey);
  if (!data) return <State loading={loading} error={error} />;
  const d = data;
  const maxSkip = d.skip_reasons.reduce((m, r) => Math.max(m, r.count), 0);
  return (
    <div className="stack">
      {error ? <State error={error} /> : null}
      <div className="kpis">
        <Kpi label="Демо-сессии" value={d.sessions} sub={Object.entries(d.personas).map(([k, v]) => persona(k) + ': ' + v).join(' · ') || '—'} />
        <Kpi label="Событий разобрано" value={d.events} sub={'показали ' + d.shown + ' · промолчали ' + d.skipped} />
        <Kpi label="Решение, p50" value={d.decision_ms_p50 + ' мс'} sub="детектор + каталог, без модели" />
        <Kpi label="Уточнения состава" value={d.refines.total} sub={'GPT ' + d.refines.live + ' · правила ' + d.refines.rules + (d.refines.live ? ' · GPT ~' + d.refines.avg_live_ms + ' мс' : '')} />
      </div>

      <div className="grid2">
        <Card title="Поездка: карточки">
          <div className="kpis small">
            <Kpi label="Показано" value={d.travel.shown} />
            <Kpi label="Оформили" value={pct(d.travel.accept_rate)} sub={d.travel.accepted + ' из ' + d.travel.shown} />
            <Kpi label="Скрыли" value={pct(d.travel.hide_rate)} sub={d.travel.hidden + ' из ' + d.travel.shown} />
          </div>
          <div className="kpis small">
            <Kpi label="Оплатили клиенты" value={money(d.travel.revenue_client)} sub="сумма оформленных пакетов" />
            <Kpi label="Доход банка (модель)" value={money(d.travel.revenue_bank_model)} sub="маржа: страховка 25%, eSIM и трансфер 10%" />
          </div>
        </Card>
        <Card title="AI-CFO: кассовый разрыв">
          <div className="kpis small">
            <Kpi label="Предупреждений" value={d.cashgap.warnings} sub="прогноз ушёл в минус" />
            <Kpi label="Поставили напоминание" value={pct(d.cashgap.action_rate)} sub={d.cashgap.reminders + ' из ' + d.cashgap.warnings} />
          </div>
        </Card>
      </div>

      <div className="grid2">
        <Card title="Антифрод">
          <div className="kpis small">
            <Kpi label="Проверено переводов" value={d.risk.checked} />
            <Kpi label="Удержано" value={d.risk.held} />
            <Kpi label="«Это я» → проведено" value={d.risk.released} />
            <Kpi label="«Не я» → отменено" value={d.risk.cancelled} />
          </div>
        </Card>
        <Card title="Почему промолчали">
          {d.skip_reasons.length ? (
            <table className="tbl compact">
              <tbody>
                {d.skip_reasons.map((r) => (
                  <tr key={r.reason}>
                    <td>{r.reason}</td>
                    <td className="num">{r.count}</td>
                    <td className="w40"><Bar value={r.count} max={maxSkip} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="muted">Пропусков нет.</div>}
        </Card>
      </div>
      <p className="note">{d.note}</p>
    </div>
  );
}
