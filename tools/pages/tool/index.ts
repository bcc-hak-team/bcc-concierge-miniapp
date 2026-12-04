import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { findTool, MODE_LABEL, Tool } from '../../catalog';
import { runTool, RunResult } from '../../runners';

// Карточка инструмента: /tools/pages/tool/index?id=payment
BccPage({
  data: {
    tool: null as Tool | null,
    modeLabel: '',
    running: false,
    result: null as RunResult | null
  },

  onLoad(query: { id?: string }) {
    const tool = findTool(query.id || '') || null;
    this.setData({ tool, modeLabel: tool ? MODE_LABEL[tool.mode] : '' });
  },

  async onTry() {
    const tool = this.data.tool;
    if (!tool || this.data.running) return;
    if (tool.demo) {
      my.navigateTo({ url: tool.demo });
      return;
    }
    this.setData({ running: true, result: null });
    const result = await runTool(tool.id);
    this.setData({ running: false, result });
  },

  /** Картинка не загрузилась — ставим заглушку из проекта. */
  onImageError() {
    if (this.data.result) this.setData({ 'result.image': '/assets/examples/placeholder.png' });
  }
});
