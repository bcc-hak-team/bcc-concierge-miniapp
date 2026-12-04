import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { paymentBridge, platformSdk } from '@shared/api/platform';

// Деньги — только после явного «да» на экране (правило 8 в CLAUDE.md):
// кнопка → окно «Оплатить N ₸?» → шторка оплаты платформы → итог → «Поделиться чеком».
// Исходы declined и timeout проверяются сценарием на экране «Мосты платформы».

const money = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

type Step = '' | 'confirm' | 'paid' | 'failed';

const MERCHANT = 'Кофейня «Зерно»';
const ITEM = { title: 'Капучино 300 мл', amount: 1500 };

BccPage({
  data: {
    merchant: MERCHANT,
    item: ITEM,
    amountText: money(ITEM.amount),
    orderId: 1001,
    paying: false,
    holdId: '',
    /** Какое окно открыто: '' — никакое. */
    step: '' as Step,
    failTitle: '',
    failText: ''
  },

  onAskConfirm() {
    this.setData({ step: 'confirm' });
  },

  onCloseDialog() {
    this.setData({ step: '' });
  },

  async onPay() {
    if (this.data.paying) return;
    this.setData({ step: '', paying: true });
    const hold = await paymentBridge.holdAmount({ orderId: this.data.orderId, totalAmount: ITEM.amount, description: MERCHANT });
    this.setData({ paying: false });

    if (hold.status === 'held') {
      this.setData({ step: 'paid', holdId: hold.holdId || '', orderId: this.data.orderId + 1 });
    } else if (hold.status === 'cancelled') {
      // Человек передумал в шторке — не ошибка: остаёмся на экране.
      snackbar.showWarning('Оплата отменена');
    } else {
      this.setData({
        step: 'failed',
        failTitle: hold.status === 'declined' ? 'Банк отказал' : 'Банк не ответил',
        failText: hold.status === 'declined' ? hold.reason : 'Деньги не списаны. Попробуйте ещё раз'
      });
    }
  },

  async onShareReceipt() {
    this.setData({ step: '' });
    try {
      const res = await platformSdk.share({
        title: 'Чек',
        content: `${MERCHANT}: ${ITEM.title}, ${money(ITEM.amount)} ₸`,
        url: `https://your-api.example.com/receipt/${this.data.holdId || this.data.orderId}`
      });
      if (res.shared) snackbar.showSuccess('Чек отправлен');
    } catch (e) {
      console.error('[pay-confirm] share failed', e);
      snackbar.showWarning('«Поделиться» работает только на телефоне');
    }
  }
});
