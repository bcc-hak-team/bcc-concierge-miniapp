import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { geoBridge, identityBridge, paymentBridge, platformSdk, readScenarios, setScenario } from '@shared/api/platform';
import type { GeoScenario, PaymentScenario } from '@shared/api/platform';
import { readMocksEnabled, setMocksEnabled } from '@shared/api/mocks';

// Отладочный экран: исходы моков мостов платформы, рубильник моков запросов
// MTK и вызовы SDK песочницы (вход, клиент, оплата) — без правки кода.

const PAYMENT: PaymentScenario[] = ['sdk', 'held', 'declined', 'cancelled', 'timeout'];
const GEO: GeoScenario[] = ['granted', 'denied', 'unavailable'];
const next = <T>(list: T[], cur: T) => list[(list.indexOf(cur) + 1) % list.length];

BccPage({
  data: {
    scenarios: readScenarios(),
    mocksEnabled: true,
    log: [] as string[]
  },

  onShow() {
    this.setData({ scenarios: readScenarios(), mocksEnabled: readMocksEnabled() });
  },

  write(line: string) {
    const time = new Date().toTimeString().slice(0, 8);
    this.setData({ log: [`${time} ${line}`, ...this.data.log].slice(0, 20) });
  },

  onToggleMocks() {
    const next = !this.data.mocksEnabled;
    setMocksEnabled(next);
    this.setData({ mocksEnabled: next });
    this.write(`моки запросов → ${next ? 'вкл' : 'выкл'}`);
  },

  onNextPayment() {
    setScenario('payment', next(PAYMENT, this.data.scenarios.payment));
    this.setData({ scenarios: readScenarios() });
  },

  onNextGeo() {
    setScenario('geo', next(GEO, this.data.scenarios.geo));
    this.setData({ scenarios: readScenarios() });
  },

  async call(name: string, run: () => Promise<unknown>) {
    this.write(`${name} …`);
    try {
      const res = await run();
      this.write(`${name} → ${res === undefined ? 'ok' : JSON.stringify(res)}`);
    } catch (e) {
      this.write(`${name} ✗ ${e instanceof Error ? e.message : JSON.stringify(e)}`);
    }
  },

  onSignIn() {
    return this.call('вход', () => platformSdk.signIn());
  },

  onIdentity() {
    return this.call('identity', () => identityBridge.getIdentity());
  },

  onPay() {
    return this.call('оплата 100 ₸', () =>
      paymentBridge.holdAmount({ orderId: Date.now() % 100000, totalAmount: 100, description: 'Проверка оплаты песочницы' })
    );
  },

  onSignOut() {
    return this.call('выход', () => platformSdk.signOut());
  },

  onGeo() {
    return this.call('geo', () => geoBridge.getLocation());
  }
});
