import { useState } from 'react';
import type { SessionDetail, SessionRow } from '../api';
import { money, persona, time } from '../api';
import { Badge, Card, Drawer, State, useApi } from '../ui';
import { MomentDrawer } from './Moments';
import { RiskTable } from './Risk';

export default function Sessions({ refreshKey, open, setOpen }: { refreshKey: number; open: string | null; setOpen: (id: string | null) => void }) {
  const { data, error, loading } = useApi<{ sessions: SessionRow[] }>('/admin/sessions?limit=200', refreshKey);
  const rows = data ? data.sessions : [];
  return (
    <div className="stack">
      <State loading={loading && !data} error={error} empty={!!data && !rows.length} />
      {rows.length ? (
        <table className="tbl hover">
          <thead><tr><th>Сессия</th><th>Клиент</th><th>Язык</th><th>Создана</th><th>Активность</th><th className="num">Моменты</th><th className="num">Сообщения</th><th className="num">Антифрод</th><th className="num">Баланс</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} onClick={() => setOpen(s.id)}>
                <td className="mono">{s.id}</td>
                <td>{persona(s.persona_id)}</td>
                <td>{s.lang.toUpperCase()}</td>
                <td className="mono">{time(s.created_at)}</td>
                <td className="mono">{time(s.updated_at)}</td>
                <td className="num">{s.moments}</td>
                <td className="num">{s.messages}</td>
                <td className="num">{s.risk}</td>
                <td className="num">{s.balance_text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {open ? <SessionDrawer id={open} refreshKey={refreshKey} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

const METRIC: Record<string, string> = {
  events: 'событий', shown: 'показали', skipped: 'промолчали', accepted: 'оформили', hidden: 'скрыли', travel_shown: 'карточек поездки',
  warnings: 'предупреждений AI-CFO', reminders: 'напоминаний', risk_checked: 'проверено переводов', risk_held: 'удержано'
};

function SessionDrawer({ id, refreshKey, onClose }: { id: string; refreshKey: number; onClose: () => void }) {
  const { data, error, loading } = useApi<SessionDetail>('/admin/sessions/' + id, refreshKey);
  const [moment, setMoment] = useState<string | null>(null);
  return (
    <Drawer title={data ? persona(data.session.persona_id) + ' · ' + id : 'Сессия ' + id} onClose={onClose}>
      <State loading={loading && !data} error={error} />
      {data ? (
        <div className="stack">
          <div className="meta muted">язык {data.session.lang.toUpperCase()} · создана {time(data.session.created_at)} · активность {time(data.session.updated_at)}</div>

          <Card title={'Метрики сессии · ' + (data.metrics.period || '')}>
            <div className="chips">
              {Object.entries(data.metrics).filter(([k]) => k !== 'period').map(([k, v]) => <span key={k} className="chip"><b>{v}</b> {METRIC[k] || k}</span>)}
            </div>
          </Card>

          <div className="grid2">
            <Card title="Счета">
              <table className="tbl compact"><tbody>
                {data.accounts.map((a) => <tr key={a.id}><td>{a.kind_label}</td><td>{a.name}{a.last4 ? ' ·' + a.last4 : ''}</td><td className="num">{a.balance_text}</td></tr>)}
              </tbody></table>
            </Card>
            <Card title="Чат">
              {data.messages.length ? (
                <div className="chat">
                  {data.messages.map((m, i) => <div key={i} className={'msg ' + m.role}><div>{m.content}</div><div className="muted small">{time(m.at)}</div></div>)}
                </div>
              ) : <div className="muted">Сообщений нет.</div>}
            </Card>
          </div>

          <Card title="Моменты">
            {data.moments.length ? (
              <table className="tbl compact hover"><tbody>
                {data.moments.map((m) => (
                  <tr key={m.id} onClick={() => setMoment(m.id)}>
                    <td className="mono">{time(m.created_at)}</td><td><Badge v={m.category || m.mode} /></td><td><Badge v={m.kind} /></td>
                    <td>{m.reason}</td><td><Badge v={m.status} /></td><td className="num">{m.total ? money(m.total) : '—'}</td>
                  </tr>
                ))}
              </tbody></table>
            ) : <div className="muted">Нет.</div>}
          </Card>

          {data.risk.length ? <Card title="Антифрод"><RiskTable rows={data.risk} /></Card> : null}

          <Card title="Последние операции">
            <table className="tbl compact"><tbody>
              {data.transactions.map((t) => <tr key={t.id}><td className="mono">{time(t.at)}</td><td>{t.title}<div className="muted small">{t.subtitle}</div></td><td className={'num ' + (t.amount < 0 ? '' : 'good')}>{t.amount_text}</td></tr>)}
            </tbody></table>
          </Card>
        </div>
      ) : null}
      {moment ? <MomentDrawer id={moment} refreshKey={refreshKey} onClose={() => setMoment(null)} /> : null}
    </Drawer>
  );
}
