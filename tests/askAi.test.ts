// Запрос к AI-бэкенду (MTK createQuery): мок, разовая подмена ответа, ошибка
// и форма настоящего запроса — без сети и без UI.
import './runtime';

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mtkErrors, mtkHost, mtkTesting } from '@bcc/mini-toolkit-query';

import { askAi } from '../src/shared/api/ai';

describe('askAi', () => {
  afterEach(() => {
    askAi.mockClear();
    mtkTesting.enableMocks();
    mtkHost.setTransport(null);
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

  test('без моков уходит POST /chat с историей диалога', async () => {
    const sent: any[] = [];
    mtkTesting.disableMocks();
    mtkHost.setTransport({
      request: async (props: any) => {
        sent.push(props);
        return { data: { content: 'из сети' }, status: 200, statusCode: 200, headers: {}, header: {} };
      }
    } as any);

    const answer = await askAi.useQuery({ messages: [{ role: 'user', content: 'Привет' }] });

    assert.equal(answer.content, 'из сети');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].method, 'POST');
    assert.match(sent[0].url, /\/chat$/);
  });
});
