import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { store } from '../../core/store';
import { plain, signed } from '../../core/engine';
import { themeCls } from '../../core/theme';
import { metricsRemote } from '../../core/remote';
import type { PilotMetrics } from '../../core/remote';

// X-02 · экономика пилота: клиенты × (конв. теста − конв. контроля) × маржа − расходы.
// X-03 · метрики ценности из счётчиков стора с явным знаменателем.

function short(n: number): string {
  if (Math.abs(n) >= 1000000) return (Math.round(n / 100000) / 10).toString().replace('.', ',') + ' млн';
  if (Math.abs(n) >= 1000) return Math.round(n / 1000) + ' тыс';
  return String(n);
}

BccPage({
  data: {
    th: themeCls(),
    eligible: 120000,
    convTest: 9,
    convCtrl: 3,
    margin: 1800,
    cost: 4000000,
    incomeText: '',
    eligibleText: '',
    marginText: '',
    costText: '',
    gauge: 0,
    metrics: [] as any[],
    metricsSrc: 'телефон'
  },
  onShow() {
    this.calc();
    this.renderMetrics(store.metrics(), 'телефон');
    metricsRemote().then((m) => {
      if (m && m.shown + m.skipped + m.warnings > 0) this.renderMetrics(m, 'бэкенд');
    });
  },
  renderMetrics(m: PilotMetrics, src: string) {
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
    this.setData({
      metrics: [
        { id: 'acc', label: 'Доля оформлений', valueText: pct(m.accepted, m.shown) + '%', pct: pct(m.accepted, m.shown), base: m.accepted + ' из ' + m.shown + ' показанных карточек' },
        { id: 'hid', label: 'Доля скрытий', valueText: pct(m.hidden, m.shown) + '%', pct: pct(m.hidden, m.shown), base: m.hidden + ' из ' + m.shown + ' показанных', coral: true },
        { id: 'rem', label: 'AI-CFO: действие после предупреждения', valueText: m.reminders + '', pct: Math.min(100, m.reminders * 20), base: 'созданных напоминаний до выплаты' },
        { id: 'sk', label: 'Решений промолчать', valueText: m.skipped + '', pct: Math.min(100, m.skipped * 10), base: 'платежей без карточки' }
      ],
      metricsSrc: src
    });
  },
  calc() {
    const d = this.data;
    const income = Math.round(d.eligible * ((d.convTest - d.convCtrl) / 100) * d.margin - d.cost);
    this.setData({
      incomeText: signed(income),
      eligibleText: short(d.eligible),
      marginText: plain(d.margin),
      costText: short(d.cost) + ' ₸',
      gauge: Math.max(2, Math.min(100, Math.round((income / 60000000) * 100)))
    });
  },
  onEligible(v: number) { this.setData({ eligible: v || 0 }); this.calc(); },
  onConvTest(v: number) { this.setData({ convTest: v || 0 }); this.calc(); },
  onConvCtrl(v: number) { this.setData({ convCtrl: v || 0 }); this.calc(); },
  onMargin(v: number) { this.setData({ margin: v || 0 }); this.calc(); },
  onCost(v: number) { this.setData({ cost: v || 0 }); this.calc(); }
});
