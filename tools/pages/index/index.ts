import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { TOOL_GROUPS } from '../../catalog';

// Мосты платформы, AI и телефон. «Готовые экраны» — отдельная страница tools/pages/examples.
BccPage({
  data: {
    groups: TOOL_GROUPS.filter((g) => g.id !== 'examples')
  },

  onOpen(e: { currentTarget: { dataset: { id: string } } }) {
    my.navigateTo({ url: `/tools/pages/tool/index?id=${e.currentTarget.dataset.id}` });
  }
});
