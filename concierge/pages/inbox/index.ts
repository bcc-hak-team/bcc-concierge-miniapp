import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { themeCls } from '../../core/theme';
import { backendOn } from '../../core/api';
import { pushesRemote, pushMark, pushSettings, pushUrl } from '../../core/remote';
import type { PushMessage } from '../../core/remote';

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
  list: [] as PushMessage[],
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
    if (!backendOn()) {
      this.setData({ loading: false, emptyText: 'Уведомления приходят с бэкенда консьержа — он выключен в «Подсказках».' });
      return;
    }
    this.setData({ loading: true });
    await pushSettings();
    const inbox = await pushesRemote();
    if (!inbox) {
      this.setData({ loading: false, emptyText: 'Бэкенд не ответил. Попробуйте позже.' });
      return;
    }
    this.list = inbox.pushes;
    this.setData({ loading: false, emptyText: inbox.reason || 'Как только в операциях появится повод, напишу сюда.' });
    this.render();
    // Открыли экран — увиденные считаем прочитанными (для аналитики на бэкенде).
    inbox.pushes.filter((p) => !p.readAt).forEach((p) => pushMark(p.id, 'read'));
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
          url: pushUrl(p.target) || (p.target === 'home' ? 'home' : ''),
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
    pushMark(p.id, 'open');
    const url = pushUrl(p.target);
    if (url) my.navigateTo({ url });
    else my.navigateBack();
  }
});
