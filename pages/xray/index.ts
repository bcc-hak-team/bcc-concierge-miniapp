import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { getRun } from '../index/lastRun';
import { plain } from '../index/scenarios';

// «Под капотом»: что сделал AI при последнем срабатывании. Для жюри.

BccPage({
  data: {
    has: false,
    title: '',
    at: '',
    totalMs: 0,
    propensity: 0,
    revenueText: '',
    danger: false,
    steps: [] as { id: number; title: string; lines: string[]; ms: number }[]
  },

  onShow() {
    const run = getRun();
    if (!run) {
      this.setData({ has: false });
      return;
    }
    this.setData({
      has: true,
      title: run.scenario.pattern,
      at: run.at,
      totalMs: run.totalMs,
      propensity: run.scenario.propensity,
      revenueText: plain(run.scenario.bankRevenue),
      danger: !!run.scenario.danger,
      steps: run.steps.map((s, id) => ({ id, title: s.title, lines: s.detail.split('\n'), ms: Math.max(0, s.ms) }))
    });
  },

  onBack() {
    my.navigateBack();
  }
});
