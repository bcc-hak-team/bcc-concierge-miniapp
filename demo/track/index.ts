import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { findTrack, ShowcaseTrack } from '../home/tracks';

// Кейсы одного трека: /demo/track/index?id=t1
BccPage({
  data: {
    track: null as ShowcaseTrack | null
  },

  onLoad(query: { id?: string }) {
    this.setData({ track: findTrack(query.id || '') || null });
  },

  onOpenCase(e: { currentTarget: { dataset: { path: string } } }) {
    my.navigateTo({ url: e.currentTarget.dataset.path });
  }
});
