import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { paymentBridge } from '@shared/api/platform';
import paymentsStore from '../../model/paymentsStore';
import { fmt, toHistoryVM } from '../../model/format';

// Сценарий «разделить счёт»: гость отмечает свои блюда, выбирает чаевые и
// платит свою часть. Позиции счёта у вас придут с бэкенда ресторана по QR.

interface BillItem {
  id: number;
  title: string;
  price: number;
  priceText: string;
  mine: boolean;
}

const TIPS = [0, 5, 10, 15];

const ITEMS: BillItem[] = [
  { id: 1, title: 'Бешбармак', price: 4900, mine: true },
  { id: 2, title: 'Салат «Алматы»', price: 2600, mine: false },
  { id: 3, title: 'Лагман', price: 3200, mine: false },
  { id: 4, title: 'Чай с чак-чаком', price: 1800, mine: true }
].map((i) => ({ ...i, priceText: fmt(i.price) }));

BccPage({
  unsubscribePayments: null as null | (() => void),

  data: {
    history: [] as ReturnType<typeof toHistoryVM>,
    items: ITEMS,
    tipItems: TIPS.map((t, id) => ({ id, label: `${t}%` })),
    tipIndex: 2,
    tip: TIPS[2],
    myTotal: 0,
    myTotalText: '0',
    paying: false,
    result: null as null | { variant: string; title: string; description: string }
  },

  onUnload() {
    if (this.unsubscribePayments) this.unsubscribePayments();
    this.unsubscribePayments = null;
  },

  onLoad() {
    // История оплат — из общего стора: подписка сразу отдаёт текущее состояние
    // и потом каждое изменение (в том числе с другого экрана).
    this.unsubscribePayments = paymentsStore.useSubscribe((state) => {
      this.setData({ history: toHistoryVM(state.history) });
    });
    paymentsStore.actions.restore().catch((e) => console.error('[payments] restore failed', e));
    this.recalc(this.data.items, this.data.tip);
  },

  recalc(items: BillItem[], tip: number) {
    const sum = items.filter((i) => i.mine).reduce((s, i) => s + i.price, 0);
    const total = Math.round(sum * (1 + tip / 100));
    this.setData({ items, tip, myTotal: total, myTotalText: fmt(total), result: null });
  },

  onToggleItem(e: { currentTarget: { dataset: { id: number } } }) {
    const id = Number(e.currentTarget.dataset.id);
    this.recalc(this.data.items.map((i) => (i.id === id ? { ...i, mine: !i.mine } : i)), this.data.tip);
  },

  onTip(id: number) {
    this.setData({ tipIndex: id });
    this.recalc(this.data.items, TIPS[id]);
  },

  async onPay() {
    if (this.data.paying) return;
    this.setData({ paying: true });
    const hold = await paymentBridge.holdAmount({ orderId: 12, totalAmount: this.data.myTotal, description: 'Стол 12' });
    if (hold.status === 'held') paymentsStore.actions.add({ title: 'Ресторан «Алатау», стол 12', amount: this.data.myTotal });
    this.setData({
      paying: false,
      result:
        hold.status === 'held'
          ? { variant: 'success', title: 'Оплачено', description: `Ваша часть — ${this.data.myTotalText} ₸` }
          : { variant: 'warning', title: 'Не оплачено', description: hold.status === 'declined' ? hold.reason : 'Попробуйте ещё раз' }
    });
  }
});
