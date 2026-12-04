// Сценарии mock-адаптеров: исходы мостов переключаются БЕЗ правки кода —
// на экране «Мосты платформы» (трек 3). Живут в storage, переживают рестарт.

/** sdk — настоящая оплата песочницы на телефоне; остальное — исход мока. */
export type PaymentScenario = 'sdk' | 'held' | 'declined' | 'cancelled' | 'timeout';
export type GeoScenario = 'granted' | 'denied' | 'unavailable';

type BridgeScenarios = {
  payment: PaymentScenario;
  geo: GeoScenario;
};

const KEY = 'app-bridge-scenarios';

const DEFAULTS: BridgeScenarios = {
  payment: 'sdk',
  geo: 'granted'
};

const readScenarios = (): BridgeScenarios => {
  try {
    const { data } = my.getStorageSync({ key: KEY });
    return { ...DEFAULTS, ...(data as Partial<BridgeScenarios> | null) };
  } catch (e) {
    return DEFAULTS;
  }
};

const setScenario = <K extends keyof BridgeScenarios>(key: K, value: BridgeScenarios[K]) => {
  my.setStorageSync({ key: KEY, data: { ...readScenarios(), [key]: value } });
};

const resetScenarios = () => {
  my.removeStorageSync({ key: KEY });
};

export { readScenarios, setScenario, resetScenarios };
