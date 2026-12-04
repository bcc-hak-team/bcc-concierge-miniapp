import { hasSdk } from '../sdk';
import { readScenarios } from '../bridgeScenarios';
import mockPaymentBridge from './mockAdapter';
import sdkPaymentBridge from './sdkAdapter';
import type { IPaymentBridge } from '../types';

// Сценарий «sdk» (по умолчанию) — настоящая шторка оплаты песочницы на
// телефоне. Остальные сценарии (held, declined, cancelled, timeout) — мок с
// нужным исходом, чтобы проверить экран; переключаются на экране «Мосты
// платформы». В симуляторе SDK нет — там всегда мок.
const paymentBridge: IPaymentBridge = {
  async holdAmount(request) {
    if (readScenarios().payment === 'sdk') {
      if (await hasSdk()) return sdkPaymentBridge.holdAmount(request);
      console.warn('[paymentBridge] SDK недоступен (симулятор) — мок, исход held');
    }
    return mockPaymentBridge.holdAmount(request);
  }
};

export default paymentBridge;
