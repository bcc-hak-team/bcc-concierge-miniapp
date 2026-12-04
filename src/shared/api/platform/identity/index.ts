import { hasSdk } from '../sdk';
import mockIdentityBridge from './mockAdapter';
import sdkIdentityBridge from './sdkAdapter';
import type { IIdentityBridge } from '../types';

// На телефоне в приложении bcc sandbox — SDK песочницы, в симуляторе BCCGalaxy — мок.
// Экраны не знают, откуда клиент.
const identityBridge: IIdentityBridge = {
  async getIdentity() {
    if (await hasSdk()) return sdkIdentityBridge.getIdentity();
    console.warn('[identityBridge] SDK недоступен (симулятор) — мок клиента');
    return mockIdentityBridge.getIdentity();
  }
};

export default identityBridge;
