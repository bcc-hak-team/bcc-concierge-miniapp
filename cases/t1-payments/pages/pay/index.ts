import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { paymentBridge } from '@shared/api/platform';
import type { PaymentHold } from '@shared/api/platform';
import paymentsStore from '../../model/paymentsStore';
import { fmt, toHistoryVM } from '../../model/format';

// Сценарий: пользователь вводит сумму → мини-апп создаёт заказ (у вас — запрос
// к своему бэкенду) → платформа показывает платёжную шторку и блокирует сумму.
// Исход шторки (успех, отказ, отмена, таймаут) меняется на экране
// «Мосты платформы» — так можно проверить каждый ответ без правки кода.
// Успешная оплата уходит в общий стор MTK (model/paymentsStore.ts) — история внизу
// экрана общая со «Счётом» и переживает перезапуск.

const RESULT: Record<PaymentHold['status'], { variant: string; title: string }> = {
  held: { variant: 'success', title: 'Оплачено' },
  declined: { variant: 'error', title: 'Банк отказал' },
  cancelled: { variant: 'warning', title: 'Оплата отменена' },
  timeout: { variant: 'warning', title: 'Платформа не ответила' }
};

BccPage({
  unsubscribePayments: null as null | (() => void),

  data: {
    history: [] as ReturnType<typeof toHistoryVM>,
    orderId: 1001,
    amount: 2500,
    paying: false,
    result: null as null | { variant: string; title: string; description: string }
  },

  onLoad() {
    // История оплат — из общего стора: подписка сразу отдаёт текущее состояние
    // и потом каждое изменение (в том числе с другого экрана).
    this.unsubscribePayments = paymentsStore.useSubscribe((state) => {
      this.setData({ history: toHistoryVM(state.history) });
    });
    paymentsStore.actions.restore().catch((e) => console.error('[payments] restore failed', e));
  },

  onUnload() {
    if (this.unsubscribePayments) this.unsubscribePayments();
    this.unsubscribePayments = null;
  },


  onAmount(value: number) {
    this.setData({ amount: value, result: null });
  },

  async onPay() {
    if (this.data.paying) return;
    this.setData({ paying: true, result: null });

    const hold = await paymentBridge.holdAmount({
      orderId: this.data.orderId,
      totalAmount: this.data.amount,
      description: 'Кофейня «Зерно»'
    });

    const view = RESULT[hold.status];
    if (hold.status === 'held') paymentsStore.actions.add({ title: 'Кофейня «Зерно»', amount: this.data.amount });
    const description =
      hold.status === 'held'
        ? `Списано ${fmt(this.data.amount)} ₸`
        : hold.status === 'declined'
          ? hold.reason
          : 'Попробуйте ещё раз';

    this.setData({
      paying: false,
      result: { ...view, description },
      orderId: hold.status === 'held' ? this.data.orderId + 1 : this.data.orderId
    });
  }
});
