import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { themeCls } from '../../core/theme';
import { store } from '../../core/store';
import { localNotificationUrl } from '../../core/local-notifications';
import type { LocalNotification } from '../../core/store';

// Персональные уведомления: бэкенд строит их только из данных клиента
// (профиль за 90 дней, свежие операции, счета) и прикладывает основания.
// Системных пушей в BCC KZ нет — показываем их здесь и в капсуле на главной.

const KIND: Record<string, string> = { transaction: 'По операции', interest: 'По вашим тратам', reminder: 'Напоминание' };
const ICON: Record<string, [string, string]> = {
  txn_travel: ['airplaneup', ''],
  txn_income: ['kzt', ''],
  txn_large: ['calculator', 'cx-ic--coral'],
  interest_cashback: ['cashback', ''],
  interest_spike: ['chartgraph', 'cx-ic--coral'],
  regular_transfer: ['repeat', ''],
  regular_utilities: ['communal', ''],
  inflow_soon: ['history', 'cx-ic--neutral'],
  idle_balance: ['safebox', '']
};

function when(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const z = (n: number) => (n < 10 ? '0' : '') + n;
  return z(d.getDate()) + '.' + z(d.getMonth() + 1) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
}

BccPage({
  list: [] as LocalNotification[],
  openId: '',
  data: {
    th: themeCls(),
    loading: true,
    items: [] as any[],
    emptyText: ''
  },
  onShow() {
    this.setData({ th: themeCls() });
    this.load();
  },
  async load() {
    this.list = store.notifications();
    this.list.filter((p) => !p.readAt).forEach((p) => store.markNotification(p.id, 'read'));
    this.list = store.notifications();
    const prefs = store.prefs();
    this.setData({ loading: false, emptyText: prefs.consent && prefs.hintsOn ? 'Как только в операциях появится повод, напишу сюда.' : 'Включите согласие и подсказки, чтобы получать персональные уведомления.' });
    this.render();
  },
  render() {
    this.setData({
      items: this.list.map((p) => {
        const ic = ICON[p.rule] || ['chat', ''];
        return {
          id: p.id,
          title: p.title,
          body: p.body,
          evidence: p.evidence,
          cta: p.cta,
          url: localNotificationUrl(p.target) || (p.target === 'home' ? 'home' : ''),
          kindText: KIND[p.kind] || 'Консьерж',
          at: when(p.createdAt),
          icon: ic[0],
          tone: ic[1],
          unread: !p.readAt,
          open: p.id === this.openId
        };
      })
    });
  },
  onWhy(e: any) {
    const id = e.currentTarget.dataset.id;
    this.openId = this.openId === id ? '' : id;
    this.render();
  },
  onCta(e: any) {
    const id = e.currentTarget.dataset.id;
    const p = this.list.filter((x) => x.id === id)[0];
    if (!p) return;
    store.markNotification(p.id, 'open');
    const url = localNotificationUrl(p.target);
    if (url) my.navigateTo({ url });
    else my.navigateBack();
  }
});
