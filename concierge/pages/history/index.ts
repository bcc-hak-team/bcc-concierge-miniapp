import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { store } from '../../core/store';
import type { HistoryItem } from '../../core/store';
import { plain } from '../../core/engine';
import { themeCls } from '../../core/theme';
import { historyRemote } from '../../core/remote';

// M-12 · история: что оформлено, что скрыто, где консьерж промолчал.

const ICON: Record<HistoryItem['kind'], [string, string]> = {
  done: ['successfilled', ''],
  reminder: ['time', ''],
  hidden: ['eyeclosed', 'cx-ico--coral'],
  skipped: ['question', 'cx-ico--dark'],
  agent: ['chat', '']
};

const FILTER: Record<number, HistoryItem['kind'][]> = {
  0: ['done', 'reminder', 'hidden', 'skipped', 'agent'],
  1: ['done', 'reminder', 'agent'],
  2: ['hidden'],
  3: ['skipped']
};

BccPage({
  openId: '',
  server: [] as HistoryItem[],
  data: {
    th: themeCls(),
    tab: 0,
    tabs: [
      { id: 0, label: 'Все' },
      { id: 1, label: 'Сделано' },
      { id: 2, label: 'Скрыто' },
      { id: 3, label: 'Молчал' }
    ],
    items: [] as any[]
  },
  onShow() {
    this.render();
    historyRemote().then((list) => {
      if (!list) return;
      this.server = list;
      this.render();
    });
  },
  render() {
    const kinds = FILTER[this.data.tab];
    const items = store
      .history()
      .concat(this.server)
      .filter((h) => kinds.indexOf(h.kind) >= 0)
      .map((h) => ({
        id: h.id,
        title: h.title,
        at: h.at,
        modeText: (h.mode === 'b2c' ? 'Я' : 'Бизнес') + (h.id.indexOf('srv-') === 0 ? ' · бэкенд' : ''),
        icon: ICON[h.kind][0],
        tone: ICON[h.kind][1],
        amountText: h.amount ? '−' + plain(h.amount) : '',
        lines: h.lines,
        open: h.id === this.openId
      }));
    this.setData({ items });
  },
  onTab(id: number) {
    this.setData({ tab: id });
    this.render();
  },
  onOpen(e: any) {
    const id = e.currentTarget.dataset.id;
    this.openId = this.openId === id ? '' : id;
    this.render();
  }
});
