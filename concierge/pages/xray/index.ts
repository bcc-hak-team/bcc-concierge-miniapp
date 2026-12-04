import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { store } from '../../core/store';
import { plain, SOURCE_LABEL } from '../../core/engine';
import { themeCls } from '../../core/theme';
import { runRemote } from '../../core/remote';

// X-01 · X-Ray последнего события, G-06 источник ответа, G-07 журнал вызовов,
// G-08 пошаговая анимация. Данные — тот же Run, что видел главный экран.

const STEP_TITLES: Record<string, string> = {
  event: 'Событие (G-01)',
  guard: 'Проверки и маскирование (G-05)',
  detect: 'Детектор и право промолчать (G-02)',
  tool: 'Инструмент (G-03)',
  card: 'Ответ'
};

BccPage({
  timers: [] as any[],
  data: {
    th: themeCls(),
    has: false,
    at: '',
    eventId: '',
    source: 'demo',
    verdict: '',
    reason: '',
    msText: '',
    toolsCount: 0,
    version: 1,
    steps: [] as { id: string; title: string; detail: string; on: boolean }[],
    facts: [] as { id: number; label: string; value: string; ok: boolean; source: string }[],
    tools: [] as { name: string; input: string; output: string; ms: number }[],
    refines: [] as { id: number; text: string; result: string; source: string }[],
    rules: [] as { id: string; what: string; limitText: string; on: boolean }[],
    outcome: ''
  },

  onShow() {
    const run = store.run();
    if (!run) {
      this.setData({ has: false });
      return;
    }
    const d = run.decision;
    const e = run.event;
    const steps: { id: string; title: string; detail: string; on: boolean }[] = [
      { id: 'event', title: STEP_TITLES.event, detail: e.merchant + ' · MCC ' + e.mcc + ' · ' + plain(e.amount) + ' · ' + run.personaName, on: false },
      { id: 'guard', title: STEP_TITLES.guard, detail: 'Согласие проверено, реквизиты карты и телефон скрыты перед моделью и журналом', on: false },
      { id: 'detect', title: STEP_TITLES.detect, detail: (d.kind === 'show' ? 'показать — ' : 'промолчать — ') + d.reason, on: false }
    ];
    run.tools.forEach((t) => steps.push({ id: 'tool-' + t.name, title: STEP_TITLES.tool + ': ' + t.name, detail: t.output, on: false }));
    steps.push({ id: 'card', title: STEP_TITLES.card, detail: d.kind === 'show' ? 'Карточка момента, итог ' + plain(run.total) : 'Только запись в ленте', on: false });
    this.setData({
      has: true,
      at: run.at,
      eventId: e.id,
      source: run.source,
      verdict: d.kind === 'show' ? 'Показать карточку' : 'Промолчать',
      reason: d.reason,
      msText: run.ms + ' мс',
      toolsCount: run.tools.length,
      version: run.version,
      steps,
      facts: d.facts.map((f, i) => ({ id: i, label: f.label, value: f.value, ok: f.ok, source: SOURCE_LABEL[f.source] })),
      tools: run.tools,
      refines: run.refines.map((r, i) => ({ id: i, text: r.text, result: r.result, source: r.source })),
      rules: store.rules().map((r) => ({ id: r.id, what: r.what, limitText: plain(r.limit), on: r.on })),
      outcome: run.outcome
    });
    this.onReplay();
    // Прогон шёл на бэкенде — журнал вызовов берём оттуда (B-14).
    if (run.runId) {
      const id = run.runId;
      runRemote(id).then((rr) => {
        const cur = store.run();
        if (!rr || !cur || cur.runId !== id) return;
        this.setData({ tools: rr.tools, toolsCount: rr.tools.length, source: rr.source, eventId: e.id + ' · ' + id });
      });
    }
  },

  onReplay() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.setData({ steps: this.data.steps.map((s) => ({ ...s, on: false })) });
    this.data.steps.forEach((_s, i) => {
      this.timers.push(
        setTimeout(() => {
          const steps = this.data.steps.map((x, j) => ({ ...x, on: j <= i }));
          this.setData({ steps });
        }, 200 + i * 380)
      );
    });
  },

  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },

  onBack() {
    my.navigateBack();
  }
});
