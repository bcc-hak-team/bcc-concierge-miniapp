import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { mtkErrors } from '@bcc/mini-toolkit-query';
import getOrders, { Scenario } from './orders';

// Экран с данными: загрузка → данные / пусто / ошибка с «Повторить».
// Скопируйте шаблон: status + orders + error, один метод load().

const SCENARIOS: Scenario[] = ['data', 'empty', 'error'];

const money = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Текст для человека, а не «[object Object]». */
function errorText(e: unknown): string {
  if (mtkErrors.isRequestFailure(e)) {
    if (e.reason === 'transport') return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз';
    const body = e.data as { message?: string } | undefined;
    return (body && body.message) || 'Сервер ответил ошибкой. Попробуйте позже';
  }
  return 'Что-то пошло не так. Попробуйте ещё раз';
}

BccPage({
  data: {
    // segment-control ждёт числовые id
    scenarios: [
      { id: 0, label: 'Данные' },
      { id: 1, label: 'Пусто' },
      { id: 2, label: 'Ошибка' }
    ],
    scenarioId: 0,
    status: 'loading' as 'loading' | 'ready' | 'error',
    orders: [] as { id: number; title: string; amountText: string }[],
    error: ''
  },

  onLoad() {
    this.load();
  },

  onScenario(id: number) {
    this.setData({ scenarioId: id });
    this.load();
  },

  async load() {
    this.setData({ status: 'loading', error: '' });
    try {
      const items = await getOrders.useQuery({ scenario: SCENARIOS[this.data.scenarioId] });
      this.setData({
        status: 'ready',
        orders: items.map((o) => ({ id: o.id, title: o.title, amountText: money(o.amount) }))
      });
    } catch (e) {
      console.error('[orders] load failed', e);
      this.setData({ status: 'error', error: errorText(e) });
    }
  }
});
