// Небольшие SVG-графики без библиотек: тонкие метки, одна ось, подсказка при наведении.
import { useState } from 'react';
import type { ReactNode } from 'react';

const W = 640;

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}><i className={'swatch' + (i.dashed ? ' dashed' : '')} style={{ background: i.dashed ? 'none' : i.color, borderColor: i.color }} />{i.label}</span>
      ))}
    </div>
  );
}

/** Линии по месяцам с перекрестием и подсказкой. */
export function LineChart({ points, series, unit, height = 220 }: {
  points: Record<string, number>[];
  series: { key: string; label: string; color: string; dashed?: boolean }[];
  unit: (v: number) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 48, r: 72, t: 12, b: 28 };
  const max = Math.max(1, ...points.flatMap((p) => series.map((s) => p[s.key]))) * 1.08;
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => pad.t + (1 - v / max) * (height - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const last = points.length - 1;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * last);
          setHover(Math.min(last, Math.max(0, i)));
        }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 8} y={y(t) + 4} className="axis" textAnchor="end">{Math.round(t)}</text>
          </g>
        ))}
        {points.map((p, i) => (i % 2 === 0 || i === last ? <text key={i} x={x(i)} y={height - 8} className="axis" textAnchor="middle">М{p.month}</text> : null))}
        {series.map((s) => (
          <g key={s.key}>
            <polyline fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round"
              points={points.map((p, i) => x(i) + ',' + y(p[s.key])).join(' ')} />
            <text x={x(last) + 8} y={y(points[last][s.key]) + 4} className="axis strong">{s.label}</text>
          </g>
        ))}
        {hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} className="crosshair" />
            {series.map((s) => <circle key={s.key} cx={x(hover)} cy={y(points[hover][s.key])} r={4.5} fill={s.color} className="ring" />)}
          </g>
        ) : null}
      </svg>
      {hover !== null ? (
        <div className="tip" style={{ left: (x(hover) / W) * 100 + '%' }}>
          <b>Месяц {points[hover].month}</b>
          {series.map((s) => <div key={s.key}><i className="dot" style={{ background: s.color }} />{s.label}: <b>{unit(points[hover][s.key])}</b></div>)}
        </div>
      ) : null}
    </div>
  );
}

/** Горизонтальные столбики: значение подписано справа, подсказка при наведении. */
export function HBars({ rows, max, format, threshold }: {
  rows: { label: ReactNode; value: number; color: string; tip?: string; text?: string; dim?: boolean }[];
  max?: number;
  format: (v: number) => string;
  threshold?: { value: number; label: string };
}) {
  const m = max || Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="hbars">
      {rows.map((r, i) => (
        <div key={i} className={'hbar' + (r.dim ? ' dim' : '')} title={r.tip}>
          <div className="hbar-label">{r.label}</div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: (r.value ? Math.max(0.6, (r.value / m) * 100) : 0) + '%', background: r.color }} />
            {threshold ? <div className="hbar-threshold" style={{ left: (threshold.value / m) * 100 + '%' }} /> : null}
          </div>
          <div className="hbar-value">{r.text || format(r.value)}</div>
        </div>
      ))}
      {threshold ? <div className="hbar-note">┆ {threshold.label}</div> : null}
    </div>
  );
}

/** Воронка: порядковая шкала одного оттенка, доля от предыдущего шага. */
export function Funnel({ steps }: { steps: { label: string; value: number; hint?: string }[] }) {
  const max = Math.max(1, steps[0] ? steps[0].value : 1);
  const shades = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)'];
  return (
    <div className="funnel">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].value : 0;
        return (
          <div key={s.label} className="funnel-row" title={s.hint}>
            <div className="hbar-label">{s.label}</div>
            <div className="hbar-track"><div className="hbar-fill" style={{ width: (s.value ? Math.max(0.6, (s.value / max) * 100) : 0) + '%', background: shades[Math.min(i, shades.length - 1)] }} /></div>
            <div className="hbar-value">{s.value}{i ? <span className="muted"> · {prev ? Math.round((s.value / prev) * 100) + '%' : '—'}</span> : null}</div>
          </div>
        );
      })}
    </div>
  );
}

export function Source({ kind }: { kind: 'live' | 'deck' | 'model' }) {
  const t = { live: 'живые данные', deck: 'из презентации', model: 'модель · допущения' }[kind];
  return <span className={'source source-' + kind}>{t}</span>;
}
