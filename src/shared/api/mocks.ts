// Сетевой AI намеренно отключён: MTK всегда использует зарегистрированные моки.
// Исходы платформенных мостов (оплата, геопозиция) переключаются отдельно.

import { mtkTesting } from '@bcc/mini-toolkit-query';

/** Автономная демо-сборка: сетевой AI отключён. */
export const DEFAULT_MOCKS_ENABLED = true;

export function readMocksEnabled(): boolean {
  return true;
}

/** На старте приложения включаем локальные ответы. */
export function applyMocks(_enabled: boolean = readMocksEnabled()): void {
  mtkTesting.enableMocks();
}

export function setMocksEnabled(_enabled: boolean): void {
  applyMocks(true);
}

/** Плагин BccApp: при запуске приложения ставит рубильник из хранилища. */
export const mocksPlugin = () => ({
  onLaunch() {
    applyMocks();
  }
});
