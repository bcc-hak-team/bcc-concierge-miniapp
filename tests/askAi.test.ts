// Запрос к AI-бэкенду (MTK createQuery): мок, разовая подмена ответа, ошибка
// и форма настоящего запроса — без сети и без UI.
import './runtime';

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mtkErrors, mtkTesting } from '@bcc/mini-toolkit-query';

import { askAi } from '../src/shared/api/ai';
import { setMocksEnabled } from '../src/shared/api/mocks';

describe('askAi', () => {
  afterEach(() => {
    askAi.mockClear();
    mtkTesting.enableMocks();
  });

  test('при включённых моках отвечает мок', async () => {
    const answer = await askAi.useQuery({ messages: [{ role: 'user', content: 'Привет' }] });
    assert.match(answer.content, /AI-помощник/);
  });

  test('mockPush подменяет один ответ', async () => {
    askAi.mockPush(() => ({ body: { content: 'тестовый ответ' }, status: 200 }));
    const answer = await askAi.useQuery({ messages: [{ role: 'user', content: 'что угодно' }] });
    assert.equal(answer.content, 'тестовый ответ');
  });

  test('ответ без content — ошибка, а не пустое сообщение', async () => {
    askAi.mockPush(() => ({ body: {}, status: 200 }));
    await assert.rejects(askAi.useQuery({ messages: [{ role: 'user', content: 'x' }] }));
  });

  test('статус 500 — RequestFailure', async () => {
    askAi.mockPush(() => ({ body: {}, status: 500 }));
    await assert.rejects(askAi.useQuery({ messages: [{ role: 'user', content: 'x' }] }), (e: unknown) => {
      assert.ok(mtkErrors.isRequestFailure(e));
      return true;
    });
  });

  test('в автономной демо-сборке моки нельзя отключить для сетевого вызова', async () => {
    setMocksEnabled(false);
    const answer = await askAi.useQuery({ messages: [{ role: 'user', content: 'Привет' }] });
    assert.match(answer.content, /AI-помощник/);
  });
});
