import { mtkFactory } from '@bcc/mini-toolkit-query';

// Запрос к вашему бэкенду. Пока его нет — мок ниже, тот же контракт.
// scenario нужен только этой демке: так мок отдаёт данные, пустой список или 500.

export type Scenario = 'data' | 'empty' | 'error';

export interface Order {
  id: number;
  title: string;
  amount: number;
}

/** Ответ бэкенда: список заказов или сообщение об ошибке. */
interface OrdersDTO {
  items?: Order[];
  message?: string;
}

const getOrders = mtkFactory.createQuery<{ scenario: Scenario }, Order[], OrdersDTO>(() => ({
  name: 'getOrders',
  query: { method: 'GET', url: 'https://your-api.example.com/orders', timeout: 10000 },
  transformResponse: (response) => response.data.items || []
}));

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

getOrders.mock(async (payload) => {
  await delay(900);
  if (payload.scenario === 'error') return { body: { message: 'Сервер недоступен' }, status: 500 };
  if (payload.scenario === 'empty') return { body: { items: [] }, status: 200 };
  return {
    body: {
      items: [
        { id: 1, title: 'Капучино', amount: 1500 },
        { id: 2, title: 'Круассан', amount: 1200 },
        { id: 3, title: 'Сырники', amount: 2400 }
      ]
    },
    status: 200
  };
});

export default getOrders;
