---
name: bcc-state
description: Use when data must be shared between screens or survive a restart (cart, history, selected items, drafts), when a screen calls your own backend, when handling request errors (non-2xx, error 19, timeouts, retries), when writing tests for stores and queries, or when working with @bcc/mini-toolkit-query (MTK) stores, queries and mocks.
---

# Состояние и запросы — MTK (`@bcc/mini-toolkit-query` 3.x)

MTK — тулкит BCC для мини-приложений: стор (состояние + reducers + actions) и запросы к бэкенду с моками. Его же используют боевые мини-приложения банка. Другие стейт-менеджеры (redux, mobx, zustand) не ставь.

Полная документация — `node_modules/@bcc/mini-toolkit-query/README.md` (повторы, отмена запросов, гонки, токен, загрузка файлов `createUpload`, отладка стора из консоли). Читай нужный раздел, прежде чем изобретать своё.

Состояние одного экрана держи в его `data` — стор нужен, когда данные видят несколько экранов, когда экран должен узнать об изменении на другом экране или когда данные переживают перезапуск.

## Где лежит

- Стор кейса — `cases/<кейс>/model/<имя>Store.ts`. Пример: `cases/t1-payments/model/paymentsStore.ts`.
- Стор или запрос, нужный нескольким кейсам, — `src/shared/model/`, а не импорт из папки другого кейса.

## Стор

```ts
// cases/t1-food/model/cartStore.ts
import { mtkFactory } from '@bcc/mini-toolkit-query';

export interface CartItem { id: number; title: string; price: number }
interface CartState { items: CartItem[]; loading: boolean }

const cartStore = mtkFactory.createStore<CartState>()({
  name: 't1-food-cart',                      // имя: лог, хранилище
  state: { items: [], loading: false },      // начальное состояние; reset() вернёт сюда
  reducers: {
    setItems(state, payload: CartItem[]) { state.items = payload; }
  },
  actions: {
    add(payload: CartItem): number {
      this.reducers.setItems([...this.state.items, payload]);   // массив целиком, не push
      this.saveToStorage(['items']).catch((e) => console.error('[cart] save', e));
      return this.state.items.length;
    },
    restore(): Promise<boolean> {
      return this.restoreFromStorage();
    }
  }
});

export default cartStore;
```

- `createStore<State>()({ … })` — пустой вызов нужен, чтобы TS знал тип состояния и вывел reducers/actions.
- В action `this`: `state` (только чтение), `reducers.x()`, `setState({ 'a.b': v })`, `reset()`, `saveToStorage(keys?)`, `restoreFromStorage()`. Других actions на `this` нет — общий шаг вынеси в обычную функцию.
- **Указывай тип возврата у action, который что-то возвращает** (`add(...): number`). Сборщик проверяет типы TypeScript 4.6 — без аннотации вывод `this` зацикливается и сборка падает, хотя `npm run typecheck` зелёный.
- Бизнес-логика — в actions. Экран вызывает `store.actions.x()`, делает `setData` и навигацию, но не строит запросы и не решает бизнес-правила.

## Экран

```ts
import cartStore from '../../model/cartStore';

BccPage({
  unsubscribeCart: null as null | (() => void),
  data: { count: 0 },

  onLoad() {
    // Сразу отдаёт текущее состояние, потом — каждое изменение (батчами, в микротаске).
    this.unsubscribeCart = cartStore.useSubscribe((state) => {
      this.setData({ count: state.items.length });
    });
    cartStore.actions.restore().catch((e) => console.error('[cart] restore', e));
  },

  onUnload() {
    if (this.unsubscribeCart) this.unsubscribeCart();   // ВСЕГДА — иначе setData в мёртвую страницу
    this.unsubscribeCart = null;
  },

  onAdd(e) {
    cartStore.actions.add(e.currentTarget.dataset.item);
  }
});
```

- Не кладите `store.state` в `data` целиком — копируйте и форматируйте то, что рисует шаблон.
- Не пишите `store.state.x = …` — только через action/reducer.
- Прочитать значение один раз: `cartStore.state.items`. Сбросить: `cartStore.reset()`.

## Запрос к своему бэкенду

```ts
// cases/t1-food/model/getMenu.ts
import { mtkFactory } from '@bcc/mini-toolkit-query';

interface MenuDTO { items: { id: number; name: string; price: number }[] }

const getMenu = mtkFactory.createQuery<{ restaurantId: number }, MenuDTO['items'], MenuDTO>((payload) => ({
  name: 'getMenu',
  query: { method: 'GET', url: `https://your-api.example.com/restaurants/${payload.restaurantId}/menu` },
  transformResponse: (response) => response.data.items
}));

// Пока бэкенда нет — мок, тот же контракт:
getMenu.mock(() => ({ body: { items: [{ id: 1, name: 'Плов', price: 2500 }] }, status: 200 }));

export default getMenu;
```

В action: `const items = await getMenu.useQuery({ restaurantId: 1 });`. Каждый `catch` — минимум `console.error` с контекстом.

## Ошибки запроса

Отказ — `RequestFailure` (`import { mtkErrors } from '@bcc/mini-toolkit-query'`; `mtkErrors.isRequestFailure(e)`). Поле `reason`: `'aborted' | 'transport' | 'status' | 'body'`. Если упал ваш `transformResponse`, `isRequestFailure` вернёт `false` — это ошибка вашего кода, а не запроса.

**Грабли BCC KZ: ответ не 2xx приходит не как `status`.** README MTK описывает 4xx/5xx как `reason: 'status'` с `e.status` и `e.data` — так работает мок. На телефоне BCC KZ сам `my.request` отклоняет ответ не 2xx (`fail` с `error: 19`, тело — в `data`), и MTK видит это как сбой транспорта: `reason: 'transport'`, `e.status` нет, исходная ошибка — в `e.cause`. Разбирайте оба варианта:

```ts
import { mtkErrors } from '@bcc/mini-toolkit-query';

/** Код HTTP-ошибки и тело ответа — одинаково на моке и в BCC KZ. */
export function httpError(e: unknown): { httpError: boolean; status?: number; body?: unknown } {
  if (!mtkErrors.isRequestFailure(e)) return { httpError: false };
  if (e.reason === 'status' || e.reason === 'body') return { httpError: true, status: e.status, body: e.data };
  const cause = e.cause as { error?: number; status?: number; data?: unknown } | undefined;
  if (cause && cause.error === 19) return { httpError: true, status: cause.status, body: cause.data };
  return { httpError: false };   // нет сети, таймаут, отмена
}
```

- Номер статуса в `cause` при `error: 19` не гарантирован — сообщение об ошибке пусть бэкенд кладёт в тело (`{ "message": "…" }`).
- `retry` в MTK по умолчанию повторяет сбои транспорта — в BCC KZ это включает и ответы 4xx. Если включаете `retry`, задайте `when`, который не повторяет `cause.error === 19` с телом от вашего сервера.
- Таймаут: `query.timeout` в мс (пример — `askAi`, `env.aiTimeoutMs`).

Ключи внешних сервисов — только на вашем бэкенде, не в URL и не в заголовках запроса из мини-приложения.

## Моки и рубильник

- Мок регистрируется рядом с запросом: `getMenu.mock(fn)`. Отвечает, пока рубильник включён (`src/shared/api/mocks.ts`, экран «Мосты платформы» → «Ответы из моков»). Выключено — запрос уходит в сеть.
- Мок подменяет только транспорт: возвращай «сырое» тело ответа (`{ body, status }`), `transformResponse` отработает как с настоящим бэкендом.
- Отказ из мока — `throw new Error('код')` или `status: 4xx/5xx`.

## Тесты (`npm test`)

Тесты в `tests/*.test.ts` на встроенном `node:test`, запускаются через `tsx`. `tests/runtime.ts` подставляет `my` для Node — импортируй его первым.

```ts
import './runtime';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mtkTesting } from '@bcc/mini-toolkit-query';
import cartStore from '../cases/t1-food/model/cartStore';
import getMenu from '../cases/t1-food/model/getMenu';

const world = mtkTesting.scenario([cartStore]);   // снимок начального состояния
afterEach(() => { world.restore(); getMenu.mockClear(); });

test('add кладёт товар', () => {
  cartStore.actions.add({ id: 1, title: 'Плов', price: 2500 });
  assert.equal(cartStore.state.items.length, 1);
});

test('меню из разового мока', async () => {
  getMenu.mockPush(() => ({ body: { items: [] }, status: 200 }));
  assert.deepEqual(await getMenu.useQuery({ restaurantId: 1 }), []);
});
```

- Разовый ответ — `mockPush` (очистка `mockClear` в `afterEach`); `mock` меняет постоянный ответ на весь прогон — в тестах не надо.
- Проверить, какой запрос реально уйдёт: `mtkTesting.disableMocks()` + `mtkHost.setTransport({ request })`, в конце — `enableMocks()` и `setTransport(null)`. Пример — `tests/askAi.test.ts`.
- Подписчики узнают об изменениях в микротаске: перед проверкой — `await mtkUtils.delay()`.
- `my.request` в тестах запрещён шимом: незамоканный запрос сразу видно.
