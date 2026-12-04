import { platformSdk, SdkTimeoutError } from '../sdk';
import type { IPaymentBridge, IPaymentHoldRequest, PaymentHold } from '../types';

type HostReply = { success?: boolean; error?: number | string; errorMessage?: string; paymentStatus?: string; message?: string; code?: unknown };

const asReply = (e: unknown): HostReply => (e && typeof e === 'object' ? (e as HostReply) : { errorMessage: String(e) });

const isCancel = (r: HostReply) =>
  r.error === 11 || r.error === '11' || /cancel|отмен/i.test(`${r.errorMessage || ''} ${r.message || ''} ${r.paymentStatus || ''}`);

// Оплата через SDK песочницы: вход, затем шторка оплаты супераппа.
// Ответ супераппа разбирается в четыре исхода контракта — экраны не меняются.
const sdkPaymentBridge: IPaymentBridge = {
  async holdAmount(request: IPaymentHoldRequest): Promise<PaymentHold> {
    try {
      const res = await platformSdk.pay({
        amount: request.totalAmount,
        refId: String(request.orderId),
        description: request.description
      });
      const holdId = res.refId || res.transactionId || res.paymentId;
      return { status: 'held', holdId: holdId ? String(holdId) : `order-${request.orderId}` };
    } catch (e) {
      console.warn('[paymentBridge] payment.pay ✗', e);
      if (e instanceof SdkTimeoutError) return { status: 'timeout' };
      const reply = asReply(e);
      if (isCancel(reply)) return { status: 'cancelled' };
      return { status: 'declined', reason: reply.errorMessage || reply.message || 'Оплата не прошла' };
    }
  }
};

export default sdkPaymentBridge;
