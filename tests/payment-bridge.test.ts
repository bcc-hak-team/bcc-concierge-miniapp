// M-09: ответ шторки оплаты песочницы → один из четырёх исходов. На телефоне это ещё
// нужно проверить; здесь — что любой ответ супераппа даёт понятный экран, а не зависание.
import './runtime';

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { platformSdk, SdkTimeoutError } from '../src/shared/api/platform/sdk';
import sdkPaymentBridge from '../src/shared/api/platform/payment/sdkAdapter';

const real = platformSdk.pay;
afterEach(() => {
  platformSdk.pay = real;
});
const req = { orderId: 42, totalAmount: 9990, description: 'AI-консьерж: пакет поездки' };

test('успех → held с номером операции', async () => {
  platformSdk.pay = async () => ({ transactionId: 'tx-1' });
  assert.deepEqual(await sdkPaymentBridge.holdAmount(req), { status: 'held', holdId: 'tx-1' });
});

test('клиент закрыл шторку → cancelled', async () => {
  platformSdk.pay = async () => {
    throw { error: 11, errorMessage: 'user cancel' };
  };
  assert.deepEqual(await sdkPaymentBridge.holdAmount(req), { status: 'cancelled' });
});

test('банк отказал → declined с причиной', async () => {
  platformSdk.pay = async () => {
    throw { error: 3, errorMessage: 'Недостаточно средств' };
  };
  assert.deepEqual(await sdkPaymentBridge.holdAmount(req), { status: 'declined', reason: 'Недостаточно средств' });
});

test('платформа молчит → timeout', async () => {
  platformSdk.pay = async () => {
    throw new SdkTimeoutError('payment.pay');
  };
  assert.deepEqual(await sdkPaymentBridge.holdAmount(req), { status: 'timeout' });
});
