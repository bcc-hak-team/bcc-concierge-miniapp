import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { TOOL_GROUPS } from '../../catalog';

// Готовые экраны на компонентах ДС (папки tools/examples/*). Вход — с главной.
BccPage({
  data: {
    groups: TOOL_GROUPS.filter((g) => g.id === 'examples')
  },

  onOpen(e: { currentTarget: { dataset: { id: string } } }) {
    my.navigateTo({ url: `/tools/pages/tool/index?id=${e.currentTarget.dataset.id}` });
  }
});
