// Рубильник моков запросов MTK. Включён — каждый запрос с зарегистрированным
// моком отвечает моком; выключен — запрос уходит в сеть. Флаг живёт в
// хранилище (переживает перезапуск), переключается на экране «Мосты платформы».
//
// Моки мостов платформы (оплата, геопозиция) — отдельная вещь, их исходы
// переключаются там же, но через bridgeScenarios.

import { mtkTesting } from '@bcc/mini-toolkit-query';
import { env } from './env';

const KEY = 'app-mocks-enabled';

/** Без адреса бэкенда моки включены — иначе запросам некуда идти. */
export const DEFAULT_MOCKS_ENABLED = !env.aiBaseUrl;

export function readMocksEnabled(): boolean {
  try {
    const { data } = my.getStorageSync({ key: KEY }) as { data?: boolean | null };
    return typeof data === 'boolean' ? data : DEFAULT_MOCKS_ENABLED;
  } catch (e) {
    return DEFAULT_MOCKS_ENABLED;
  }
}

/** Применить флаг к MTK (вызывается при запуске и при переключении). */
export function applyMocks(enabled: boolean = readMocksEnabled()): void {
  if (enabled) mtkTesting.enableMocks();
  else mtkTesting.disableMocks();
}

export function setMocksEnabled(enabled: boolean): void {
  my.setStorageSync({ key: KEY, data: enabled });
  applyMocks(enabled);
}

/** Плагин BccApp: при запуске приложения ставит рубильник из хранилища. */
export const mocksPlugin = () => ({
  onLaunch() {
    applyMocks();
  }
});
