import { bridgeStub } from '../bridgeStub';
import { readScenarios } from '../bridgeScenarios';
import type { IPaymentBridge, IPaymentHoldRequest, PaymentHold } from '../types';

// Небольшая пауза, чтобы экран ожидания оплаты был виден глазами в
// симуляторе, но не тормозил тесты.
const MOCK_DELAY_MS = 300;
const MOCK_TIMEOUT_DELAY_MS = 1500;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Исход управляется сценарием (экран «Мосты платформы» переключает без
// правки кода). Дефолт — held.
const mockPaymentBridge: IPaymentBridge = {
  async holdAmount(request: IPaymentHoldRequest): Promise<PaymentHold> {
    const picked = readScenarios().payment;
    // «sdk» без SDK (симулятор) — мок с успешным исходом.
    const scenario = picked === 'sdk' ? 'held' : picked;

    // Видимая заглушка вместо нативного шита оплаты.
    await bridgeStub(
      'Мост оплаты (заглушка)',
      `Платформа заблокирует ${request.totalAmount} ₸ по заказу ${request.orderId}\nСценарий: ${scenario}`
    );

    if (scenario === 'timeout') {
      await delay(MOCK_TIMEOUT_DELAY_MS);
      return { status: 'timeout' };
    }

    await delay(MOCK_DELAY_MS);

    if (scenario === 'declined') {
      return { status: 'declined', reason: 'Недостаточно средств (мок)' };
    }
    if (scenario === 'cancelled') {
      return { status: 'cancelled' };
    }

    // holdId мок отдаёт от заказа: в логах сразу видно, к чему привязан холд.
    return { status: 'held', holdId: `mock-hold-${request.orderId}` };
  }
};

export default mockPaymentBridge;
