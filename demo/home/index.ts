import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { isDark, toggleTheme } from '@shared/api/theme';
import { TRACKS, casesLabel } from './tracks';

BccPage({
  data: {
    tracks: TRACKS.map((t) => ({
      id: t.id,
      icon: t.icon,
      title: t.title,
      caption: t.caption,
      casesText: casesLabel(t.cases.length)
    })),
    casesCount: TRACKS.reduce((n, t) => n + t.cases.length, 0),
    toolsText: 'Оплата, профиль клиента, геопозиция, QR-сканер, камера, AI',
    examplesText: 'Шторки, календарь, слайдер, шаги, фильтры, оплата',
    dark: false
  },

  onShow() {
    this.setData({ dark: isDark() });
  },

  onToggleTheme() {
    toggleTheme();
    this.setData({ dark: isDark() });
  },

  onOpenTools() {
    my.navigateTo({ url: '/tools/pages/index/index' });
  },

  onOpenExamples() {
    my.navigateTo({ url: '/tools/pages/examples/index' });
  },

  onOpenTrack(e: { currentTarget: { dataset: { id: string } } }) {
    my.navigateTo({ url: `/demo/track/index?id=${e.currentTarget.dataset.id}` });
  }
});
