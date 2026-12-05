import { useState } from 'react';
import type { MomentRow, Overview } from '../api';
import { money } from '../api';
import { Funnel, HBars, LineChart, Legend, Source } from '../charts';
import { CATEGORY_EV, DEFAULTS, MARKET, PROPENSITY, PROPENSITY_THRESHOLD, SCENARIOS_TOTAL, TRIP, effect, int, mln, thousands } from '../model';
import type { Params } from '../model';
import { Card, Kpi, useApi } from '../ui';

const IN_CARD = ['insurance', 'esim', 'transfer'];

export default function Analytics({ refreshKey }: { refreshKey: number }) {
  const [p, setP] = useState<Params>(DEFAULTS);
  const e = effect(p);
  const ov = useApi<Overview>('/admin/overview', refreshKey);
  const ms = useApi<{ moments: MomentRow[] }>('/admin/moments?limit=1000', refreshKey);
  const rows = ms.data ? ms.data.moments : [];
  const shown = rows.filter((m) => m.kind === 'show');
  const live = ov.data;

  return (
    <div className="stack">
      <div className="banner">
        Прототип для хакатона: данные синтетические, бизнес-эффект — модель с допущениями, не результат пилота.
        У каждого блока подписан источник цифр.
      </div>

      <Card title="Модель эффекта для банка" extra={<Source kind="model" />}>
        <div className="kpis small">
          <Kpi label="Cross-sell выручка в год" value={mln(e.revenueYear)} sub={int(e.dealsMonth) + ' сделок/мес × ' + money(p.revenuePerDeal)} />
          <Kpi label="Прирост конверсии" value={'+' + Math.round(e.uplift * 100) + '%'} sub={'конверсия ' + pct1(p.conv) + ' против контроля ' + pct1(p.control)} />
          <Kpi label="Удержанные клиенты" value={int(e.savedClients)} sub={'в год при −' + pct1(p.churnCut) + ' оттока'} />
          <Kpi label="Охват подсказками" value={int(e.reachMonth)} sub="клиентов в месяц" />
        </div>
        <div className="kpis small">
          <Kpi label="Прирост к контролю" value={mln(e.incrementalYear)} sub="выручка с AI минус без AI, в год" />
          <Kpi label="Ценность удержания" value={mln(e.savedValue)} sub={int(e.savedClients) + ' × ' + money(p.clientValue) + ' маржи в год'} />
          <Kpi label="ROI за год" value={<span className={e.roi >= 0 ? 'good' : 'bad'}>{Math.round(e.roi * 100)}%</span>} sub={'(эффект − затраты) / затраты ' + mln(p.costPerYear)} />
          <Kpi label="Окупаемость" value={e.paybackMonths === null ? '—' : e.paybackMonths.toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' мес'} sub="затраты / эффект в месяц" />
        </div>
        <div className="grid2 wide-left">
          <div>
            <div className="chart-title">Накопленная cross-sell выручка, млн ₸</div>
            <Legend items={[{ label: 'с AI', color: 'var(--series-1)' }, { label: 'контроль', color: 'var(--series-neutral)', dashed: true }]} />
            <LineChart points={e.cumulative} unit={(v) => v.toFixed(1) + ' млн ₸'}
              series={[{ key: 'ai', label: 'с AI', color: 'var(--series-1)' }, { key: 'control', label: 'контроль', color: 'var(--series-neutral)', dashed: true }]} />
          </div>
          <div className="params">
            <Param label="MAU приложения" value={p.mau} step={100000} onChange={(v) => setP({ ...p, mau: v })} />
            <Param label="Получают подсказку, %" value={p.reach * 100} step={1} onChange={(v) => setP({ ...p, reach: v / 100 })} />
            <Param label="Открывают (CTR), %" value={p.ctr * 100} step={0.5} onChange={(v) => setP({ ...p, ctr: v / 100 })} />
            <Param label="Конверсия из открытия, %" value={p.conv * 100} step={0.5} onChange={(v) => setP({ ...p, conv: v / 100 })} />
            <Param label="Конверсия без AI (контроль), %" value={p.control * 100} step={0.5} onChange={(v) => setP({ ...p, control: v / 100 })} />
            <Param label="Доход банка на сделку, ₸" value={p.revenuePerDeal} step={500} onChange={(v) => setP({ ...p, revenuePerDeal: v })} />
            <Param label="Годовой отток, %" value={p.churn * 100} step={1} onChange={(v) => setP({ ...p, churn: v / 100 })} />
            <Param label="Снижение оттока, %" value={p.churnCut * 100} step={1} onChange={(v) => setP({ ...p, churnCut: v / 100 })} />
            <div className="params-sep">Для ROI (в презентации их нет — допущения админки)</div>
            <Param label="Маржа с клиента в год, ₸" value={p.clientValue} step={1000} onChange={(v) => setP({ ...p, clientValue: v })} />
            <Param label="Затраты на запуск и работу в год, ₸" value={p.costPerYear} step={5_000_000} onChange={(v) => setP({ ...p, costPerYear: v })} />
            <button className="btn ghost small" onClick={() => setP(DEFAULTS)}>Сбросить к значениям презентации</button>
          </div>
        </div>
        <p className="note">
          Формула из презентации: база × охват × CTR × конверсия × доход × 12. Значения по умолчанию — консервативная гипотеза команды
          (DBS, McKinsey, BCG); на пилоте их заменяют данными банка. ROI = (прирост к контролю + ценность удержания − затраты) / затраты.
        </p>
      </Card>

      <div className="grid2">
        <Card title="Воронка на демо-сессиях" extra={<Source kind="live" />}>
          {live ? (
            <>
              <Funnel steps={[
                { label: 'Операций разобрано', value: rows.length },
                { label: 'Найден сценарий', value: rows.filter((m) => m.category).length, hint: 'поездка или кассовый разрыв' },
                { label: 'Показали карточку', value: shown.length },
                { label: 'Клиент ответил', value: shown.filter((m) => m.status !== 'shown').length, hint: 'оформил или скрыл' },
                { label: 'Оформили', value: shown.filter((m) => m.status === 'confirmed').length }
              ]} />
              <div className="kpis small">
                <Kpi label="Промолчали" value={live.skipped} sub="нет данных или сценарий не подошёл" />
                <Kpi label="Доход банка по заявкам" value={money(live.travel.revenue_bank_model)} sub="модель маржи по оформленным пакетам" />
                <Kpi label="Уточнения через GPT" value={live.refines.live + ' из ' + live.refines.total} sub={live.refines.live ? '~' + live.refines.avg_live_ms + ' мс' : 'GPT не вызывался'} />
              </div>
            </>
          ) : <div className="muted">{ov.error || 'Загрузка…'}</div>}
        </Card>

        <Card title="Один билет в Турцию — доход по этапам" extra={<Source kind="deck" />}>
          <HBars format={(v) => '~' + money(v)} rows={TRIP.stages.map((s) => ({
            label: <><b>{s.stage}</b><div className="muted small">{s.items}</div></>, value: s.value, color: 'var(--series-1)', text: s.text, tip: s.items
          }))} />
          <div className="hero"><b>≈{money(TRIP.total)}</b> прямого дохода с одной поездки вместо одной транзакции. Не больше одного предложения в три дня.</div>
          <p className="note">{TRIP.note}</p>
        </Card>
      </div>

      <div className="grid2">
        <Card title="Один платёж — десять предложений: вероятность отклика" extra={<Source kind="deck" />}>
          <Legend items={[{ label: 'продукт банка', color: 'var(--series-1)' }, { label: 'сервис партнёра', color: 'var(--series-2)' }]} />
          <HBars max={1} format={(v) => Math.round(v * 100) + '%'} threshold={{ value: PROPENSITY_THRESHOLD, label: 'порог показа 35% · согласие · тихие часы' }}
            rows={PROPENSITY.map((r) => ({
              label: <>{r.label}{r.mvp && IN_CARD.indexOf(r.mvp) >= 0 ? <span className="tag">в карточке MVP</span> : null}</>,
              value: r.p, color: r.owner === 'bank' ? 'var(--series-1)' : 'var(--series-2)', tip: (r.owner === 'bank' ? 'Продукт банка' : 'Партнёр') + ' · ' + Math.round(r.p * 100) + '%'
            }))} />
          <p className="note">Air Astana, MCC 4511, 185 000 ₸, двое, ALA → IST. Паттерн «поездка за рубеж» 94%, решение за 254 мс, 8 агентов.</p>
        </Card>

        <Card title="Ожидаемая выручка сценариев по категориям" extra={<Source kind="deck" />}>
          <HBars format={(v) => thousands(v) + ' ₸'} rows={CATEGORY_EV.map((c) => ({ label: c.category, value: c.ev, color: 'var(--series-1)', tip: c.category + ': EV ' + money(c.ev) }))} />
          <p className="note">EV = доход банка × propensity за одно срабатывание по всем сценариям категории. Это модельные значения для сравнения категорий,
            не прогноз выручки. Библиотека: {SCENARIOS_TOTAL.b2c} сценария B2C и {SCENARIOS_TOTAL.b2b} B2B.</p>
        </Card>
      </div>

      <Card title="Почему сейчас: рынок" extra={<Source kind="deck" />}>
        <div className="kpis small">
          {MARKET.map((m) => <Kpi key={m.value} label={m.src} value={m.value} sub={m.text} />)}
        </div>
      </Card>
    </div>
  );
}

function pct1(x: number): string {
  return (Math.round(x * 1000) / 10).toLocaleString('ru-RU') + '%';
}

function Param({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="param">
      <span>{label}</span>
      <input className="input num" type="number" min={0} step={step} value={Math.round(value * 100) / 100}
        onChange={(ev) => { const v = parseFloat(ev.target.value); onChange(isNaN(v) ? 0 : v); }} />
    </label>
  );
}
