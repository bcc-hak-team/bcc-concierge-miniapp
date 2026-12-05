import { useState } from 'react';
import type { MomentFull, MomentRow } from '../api';
import { money, persona, time } from '../api';
import { Badge, Card, Drawer, Json, State, label, useApi } from '../ui';

export default function Moments({ refreshKey, onSession }: { refreshKey: number; onSession: (id: string) => void }) {
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const q = new URLSearchParams();
  if (kind) q.set('kind', kind);
  if (category) q.set('category', category);
  if (status) q.set('status', status);
  const { data, error, loading } = useApi<{ moments: MomentRow[] }>('/admin/moments?' + q.toString(), refreshKey);
  const rows = data ? data.moments : [];
  return (
    <div className="stack">
      <div className="filters">
        <Select value={kind} onChange={setKind} options={[['', 'Все решения'], ['show', 'Показали'], ['skip', 'Не показали']]} />
        <Select value={category} onChange={setCategory} options={[['', 'Все сценарии'], ['travel', 'Поездка'], ['cashgap', 'Кассовый разрыв']]} />
        <Select value={status} onChange={setStatus} options={[['', 'Любой статус'], ['shown', 'Показана'], ['confirmed', 'Оформлено'], ['cancelled', 'Скрыта'], ['skipped', 'Пропуск']]} />
        <span className="muted">{rows.length} записей</span>
      </div>
      <State loading={loading && !data} error={error} empty={!!data && !rows.length} />
      {rows.length ? (
        <table className="tbl hover">
          <thead>
            <tr><th>Время</th><th>Клиент</th><th>Сценарий</th><th>Решение</th><th>Причина</th><th>Статус</th><th className="num">Итог</th><th>Уточнения</th><th>Код</th></tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} onClick={() => setOpen(m.id)}>
                <td className="mono">{time(m.created_at)}</td>
                <td>{persona(m.persona_id)}</td>
                <td><Badge v={m.category || m.mode} /></td>
                <td><Badge v={m.kind} /></td>
                <td>{m.reason}{m.missing.length ? <div className="muted small">нет: {m.missing.join(', ')}</div> : null}</td>
                <td><Badge v={m.status} /></td>
                <td className="num">{m.total ? money(m.total) : '—'}</td>
                <td>{m.refines ? m.refines + (m.refine_live ? ' (GPT ' + m.refine_live + ')' : '') : '—'}</td>
                <td className="mono">{m.result_code || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {open ? <MomentDrawer id={open} refreshKey={refreshKey} onClose={() => setOpen(null)} onSession={onSession} /> : null}
    </div>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
}

export function MomentDrawer({ id, refreshKey, onClose, onSession }: { id: string; refreshKey: number; onClose: () => void; onSession?: (id: string) => void }) {
  const { data, error, loading } = useApi<{ moment: MomentFull }>('/admin/moments/' + id, refreshKey);
  const m = data ? data.moment : null;
  return (
    <Drawer title={m ? m.decision.reason : 'Момент ' + id} onClose={onClose}>
      <State loading={loading && !m} error={error} />
      {m ? (
        <div className="stack">
          <div className="meta">
            <Badge v={m.decision.category || m.mode} /> <Badge v={m.decision.kind} /> <Badge v={m.status} />
            <span className="muted">v{m.version} · {time(m.created_at)} · {m.ms} мс · решение: {m.source.decision}{m.source.refine ? ' · уточнение: ' + label(m.source.refine) : ''}</span>
          </div>
          <div className="meta">
            <span>{persona(m.persona_id)}</span>
            {onSession ? <button className="link" onClick={() => { onClose(); onSession(m.session_id); }}>сессия {m.session_id}</button> : <span className="mono">{m.session_id}</span>}
            <span className="mono muted">{m.id} · операция {m.op_id}</span>
          </div>

          <Card title="Факты решения">
            <table className="tbl compact">
              <tbody>
                {m.decision.facts.map((f) => (
                  <tr key={f.label}><td className="w30">{f.label}</td><td>{f.value}</td><td><span className={'src ' + (f.ok ? '' : 'bad')}>{f.source_label}</span></td></tr>
                ))}
                {m.decision.missing.map((x) => <tr key={x}><td className="w30">{x}</td><td className="bad">нет данных</td><td /></tr>)}
              </tbody>
            </table>
          </Card>

          {m.decision.considered && m.decision.considered.length ? (
            <Card title={'Рассмотрено ' + m.decision.considered.length + ' вариантов'}>
              <table className="tbl compact">
                <thead><tr><th>Вариант</th><th>Чей</th><th className="num">Цена</th><th>Итог</th><th>Почему</th></tr></thead>
                <tbody>
                  {m.decision.considered.map((c) => (
                    <tr key={c.id} className={c.status === 'skip' ? 'dim' : ''}>
                      <td>{c.label}</td><td>{c.owner}</td><td className="num">{c.price ? money(c.price) : '—'}</td>
                      <td><Badge v={c.status} text={c.status === 'skip' ? 'пропущен' : undefined} /></td><td>{c.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : null}

          {m.services.length ? (
            <Card title={'Пакет · итог ' + m.total_text}>
              <ul className="list">
                {m.services.map((s) => <li key={s.id}><span className={s.checked ? '' : 'strike'}>{s.title}</span> <b>{s.price_text}</b>{s.optional ? <span className="muted"> · по желанию</span> : null}</li>)}
              </ul>
              {m.economics ? (
                <div className="eco">
                  <div>Клиент платит: <b>{m.economics.client_total_text}</b> · доход банка (модель): <b>{m.economics.bank_income_text}</b></div>
                  <ul className="muted small">{m.economics.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
              ) : null}
            </Card>
          ) : null}

          {m.forecast_view ? (
            <Card title="Прогноз до зарплаты">
              <table className="tbl compact">
                <tbody>
                  <tr><td>Остаток</td><td className="num">{m.forecast_view.balance_text}</td></tr>
                  <tr><td>Ожидается поступлений</td><td className="num">{m.forecast_view.expected_text}</td></tr>
                  <tr><td>Зарплата</td><td className="num">{m.forecast_view.payroll_text}</td></tr>
                  <tr><td>После выплаты</td><td className={'num ' + (m.forecast_view.warning ? 'bad' : '')}>{m.forecast_view.after_text}</td></tr>
                </tbody>
              </table>
            </Card>
          ) : null}

          {m.refines.length ? (
            <Card title="Уточнения клиента">
              <table className="tbl compact">
                <thead><tr><th>Фраза</th><th>Результат</th><th>Кто разобрал</th><th className="num">мс</th></tr></thead>
                <tbody>
                  {m.refines.map((r, i) => (
                    <tr key={i}><td>«{r.text}»</td><td>{r.result}{r.total !== undefined ? ' → ' + money(r.total) : ''}{r.why ? <div className="muted small">{r.why}</div> : null}</td><td><Badge v={r.source} /></td><td className="num">{r.ms}</td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : null}

          {m.result ? (
            <Card title={'Результат · ' + m.result.code}>
              <div><b>{m.result.title}</b> · {m.result.total_text}</div>
              <ul className="list">{m.result.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            </Card>
          ) : null}

          <Card title="Шаги">
            <ol className="steps">
              {m.steps.map((s) => <li key={s.id}><b>{s.title}</b> <span className="muted">{s.ms} мс</span><div>{s.detail}</div></li>)}
            </ol>
          </Card>

          {m.tools.length ? (
            <Card title="Вызовы инструментов">
              {m.tools.map((t, i) => (
                <details key={i} className="tool">
                  <summary><span className="mono">{t.name}</span> <span className="muted">{t.ms} мс</span></summary>
                  <div className="grid2"><div><div className="muted small">вход</div><Json value={t.input} /></div><div><div className="muted small">выход</div><Json value={t.output} /></div></div>
                </details>
              ))}
            </Card>
          ) : null}

          <details className="tool"><summary>Событие (как пришло)</summary><Json value={m.event} /></details>
        </div>
      ) : null}
    </Drawer>
  );
}
