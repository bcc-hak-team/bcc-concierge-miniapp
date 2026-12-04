// Стор истории оплат (трек 1): actions, подписка, сохранение между запусками.
import './runtime';

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mtkTesting, mtkUtils } from '@bcc/mini-toolkit-query';

import paymentsStore from '../cases/t1-payments/model/paymentsStore';
import { toHistoryVM } from '../cases/t1-payments/model/format';
import { clearStorage } from './runtime';

const world = mtkTesting.scenario([paymentsStore]);

describe('paymentsStore', () => {
  afterEach(() => {
    world.restore();
    clearStorage();
  });

  test('add кладёт оплату первой и хранит не больше пяти', () => {
    for (let i = 1; i <= 6; i++) paymentsStore.actions.add({ title: `Заказ ${i}`, amount: i * 100 });

    assert.equal(paymentsStore.state.history.length, 5);
    assert.equal(paymentsStore.state.history[0].title, 'Заказ 6');
    assert.equal(paymentsStore.state.history[4].title, 'Заказ 2');
  });

  test('подписчик узнаёт об изменении', async () => {
    const seen: number[] = [];
    const off = paymentsStore.useSubscribe((s) => seen.push(s.history.length));

    paymentsStore.actions.add({ title: 'Кофе', amount: 1200 });
    await mtkUtils.delay();
    off();

    assert.equal(seen[seen.length - 1], 1);
  });

  test('история переживает перезапуск: saveToStorage → reset → restore', async () => {
    paymentsStore.actions.add({ title: 'Кофе', amount: 1200 });
    await mtkUtils.delay();

    paymentsStore.reset();
    assert.equal(paymentsStore.state.history.length, 0);

    assert.equal(await paymentsStore.actions.restore(), true);
    assert.equal(paymentsStore.state.history[0].title, 'Кофе');
  });

  test('toHistoryVM форматирует сумму с пробелами', () => {
    const [vm] = toHistoryVM([{ id: 1, title: 'Ужин', amount: 12500, at: Date.now() }]);
    assert.equal(vm.amountText, '12 500');
  });
});
