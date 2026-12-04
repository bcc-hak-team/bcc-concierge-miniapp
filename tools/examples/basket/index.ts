import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { paymentBridge } from '@shared/api/platform';
import cartStore, { CartLine, money, productById, totals } from '../cart/cartStore';

// Корзина: тот же стор, что у каталога. Способ получения (segment-control),
// промокод (input-text с иконкой «применить» и подписью-ошибкой), итог
// (info-field), оплата после подтверждения в modal, после оплаты корзина пустеет.

const DELIVERY_FEE = 800;
const FREE_DELIVERY_FROM = 5000;
const PROMOS: Record<string, number> = { BCC10: 0.1 };

type Caption = { leftPart: string; type: 'default' | 'error' | 'success'; isRender: boolean };

BccPage({
  unsubscribe: null as null | (() => void),

  data: {
    lines: [] as Array<{ id: number; title: string; qtyText: string; sumText: string }>,
    deliveryItems: [
      { id: 0, label: 'Доставка' },
      { id: 1, label: 'Самовывоз' }
    ],
    delivery: 0,
    promo: '',
    promoState: '' as '' | 'ok' | 'bad',
    promoCaption: null as Caption[] | null,
    goodsText: '0',
    discount: 0,
    discountText: '0',
    deliveryFee: 0,
    deliveryText: '',
    total: 0,
    totalText: '0',
    step: '' as '' | 'confirm' | 'paid',
    paying: false,
    paidText: ''
  },

  onLoad() {
    this.unsubscribe = cartStore.useSubscribe((state) => this.render(state.lines));
  },

  onUnload() {
    if (this.unsubscribe) this.unsubscribe();
  },

  /** Всё, что считается из корзины и выбора человека, — в одном месте. */
  render(cart: CartLine[] = cartStore.state.lines) {
    const goods = totals(cart).sum;
    const rate = this.data.promoState === 'ok' ? PROMOS[this.data.promo.trim().toUpperCase()] || 0 : 0;
    const discount = Math.round(goods * rate);
    const deliveryFee = this.data.delivery === 0 && goods - discount < FREE_DELIVERY_FROM ? DELIVERY_FEE : 0;
    const total = goods - discount + deliveryFee;
    this.setData({
      lines: cart.map((l) => {
        const p = productById(l.productId);
        return { id: l.productId, title: p ? p.title : '—', qtyText: `${l.qty} шт × ${money(p ? p.price : 0)} ₸ · нажмите, чтобы убрать`, sumText: money(p ? p.price * l.qty : 0) };
      }),
      goodsText: money(goods),
      discount,
      discountText: money(discount),
      deliveryFee,
      deliveryText: deliveryFee ? money(deliveryFee) : 'Бесплатно',
      total,
      totalText: money(total)
    });
  },

  onDelivery(id: number) {
    this.setData({ delivery: id });
    this.render();
  },

  onPromo(value: string) {
    this.setData({ promo: value, promoState: '', promoCaption: null });
    this.render();
  },

  onApplyPromo() {
    const ok = !!PROMOS[this.data.promo.trim().toUpperCase()];
    this.setData({
      promoState: ok ? 'ok' : 'bad',
      promoCaption: [{ leftPart: ok ? 'Скидка применена' : 'Такого промокода нет', type: ok ? 'success' : 'error', isRender: true }]
    });
    this.render();
  },

  onRemove(e: { currentTarget: { dataset: { id: number } } }) {
    const id = Number(e.currentTarget.dataset.id);
    const p = productById(id);
    cartStore.actions.setQty({ productId: id, qty: 0 });
    if (p) snackbar.showSuccess(`${p.title} убран из корзины`);
  },

  onCheckout() {
    this.setData({ step: 'confirm' });
  },

  onCloseDialog() {
    this.setData({ step: '' });
  },

  async onPay() {
    if (this.data.paying) return;
    const total = this.data.total;
    this.setData({ step: '', paying: true });
    const hold = await paymentBridge.holdAmount({ orderId: Date.now() % 100000, totalAmount: total, description: 'Кофейня «Зерно»' });
    this.setData({ paying: false });
    if (hold.status === 'held') {
      this.setData({ step: 'paid', paidText: `${money(total)} ₸ · ${this.data.delivery === 0 ? 'привезём за 30–40 минут' : 'заберите на кассе'}` });
    } else if (hold.status === 'cancelled') {
      snackbar.showWarning('Оплата отменена');
    } else {
      snackbar.showWarning(hold.status === 'declined' ? hold.reason : 'Банк не ответил, деньги не списаны');
    }
  },

  onDone() {
    this.setData({ step: '' });
    cartStore.actions.clear();
  },

  onBack() {
    my.navigateBack();
  }
});
