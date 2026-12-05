import type { RiskCase } from '../api';
import { money, persona, time } from '../api';
import { Badge, State, useApi } from '../ui';

export default function Risk({ refreshKey, onSession }: { refreshKey: number; onSession: (id: string) => void }) {
  const { data, error, loading } = useApi<{ cases: RiskCase[] }>('/admin/risk', refreshKey);
  const rows = data ? data.cases : [];
  return (
    <div className="stack">
      <p className="note">Симулятор риск-сервиса: скор по сигналам, решение и ответ клиента. Деньги списываются один раз и только после «Это я».</p>
      <State loading={loading && !data} error={error} empty={!!data && !rows.length} />
      {rows.length ? <RiskTable rows={rows} onSession={onSession} /> : null}
    </div>
  );
}

export function RiskTable({ rows, onSession }: { rows: RiskCase[]; onSession?: (id: string) => void }) {
  return (
    <table className="tbl">
      <thead><tr><th>Время</th>{onSession ? <th>Клиент</th> : null}<th>Получатель</th><th className="num">Сумма</th><th className="num">Скор</th><th>Сигналы</th><th>Статус</th></tr></thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.case_id}>
            <td className="mono">{time(c.created_at)}<div className="muted small">{c.case_id}</div></td>
            {onSession ? <td><button className="link" onClick={() => c.session_id && onSession(c.session_id)}>{persona(c.persona_id || '')}</button></td> : null}
            <td>{c.event.recipient || '—'}{c.event.note ? <div className="muted small">«{c.event.note}»</div> : null}</td>
            <td className="num">{money(c.event.amount)}<div className="muted small">обычно {money(c.event.usual)}</div></td>
            <td className="num"><span className={'score ' + (c.score >= 70 ? 'hi' : c.score >= 40 ? 'mid' : 'lo')}>{c.score}</span></td>
            <td><div className="chips">{c.signals.map((s) => <span key={s.id} className="chip">{s.title} <b>+{s.weight}</b></span>)}</div></td>
            <td><Badge v={c.status} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
