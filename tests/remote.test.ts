// Связка консьержа с бэкендом: ответы → store, отказ → откат на телефон.
import './runtime';

import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { store } from '../concierge/core/store';
import { syncBank, moveRemote, fraudRemote, chatRemote } from '../concierge/core/remote';
import { fraudCheck, scamTransfer } from '../concierge/core/fraud';

const g = globalThis as any;
const realRequest = g.my.request;

type Route = (body: any) => { status: number; data: any };
let routes: Record<string, Route> = {};
let calls: { url: string; headers: any; body: any }[] = [];

function serve(r: Record<string, Route>) {
  routes = r;
  calls = [];
  g.my.request = (o: any) => {
    const path = o.url.replace(/^https?:\/\/[^/]+/, '');
    const body = o.data ? JSON.parse(o.data) : undefined;
    calls.push({ url: path, headers: o.headers, body });
    const h = routes[o.method + ' ' + path.split('?')[0]];
    setTimeout(() => {
      if (!h) return o.fail({ status: 0 });
      const res = h(body);
      o.success({ status: res.status, data: res.data });
    }, 1);
  };
}

const ACCOUNTS = {
  accounts: [
    { id: 'acc-kk', kind: 'card', name: '#картакарта', last4: '4417', brand: 'BCC', balance: 425300 },
    { id: 'acc-dep', kind: 'deposit', name: 'Депозит «Накопительный» 14%', last4: '7054', brand: 'BCC', balance: 1000000, rate: 14 }
  ]
};
const OPS = { operations: [{ id: 'op-1', title: 'Зарплата', subtitle: 'Зачисление', amount: 890000 }] };

describe('бэкенд консьержа', () => {
  beforeEach(() => {
    store.factoryReset();
    store.setPersona('aigerim');
  });
  afterEach(() => {
    g.my.request = realRequest;
  });

  test('счета и лента с бэкенда заменяют демо-данные, персона в заголовке', async () => {
    serve({ 'GET /accounts': () => ({ status: 200, data: ACCOUNTS }), 'GET /operations': () => ({ status: 200, data: OPS }) });
    assert.equal(await syncBank('aigerim'), true);
    assert.equal(store.balance('aigerim'), 425300);
    assert.deepEqual(store.accounts('aigerim').map((a) => a.id), ['acc-kk', 'acc-dep']);
    assert.equal(store.accounts('aigerim')[1].tone, 'gold');
    assert.equal(store.feed('aigerim')[0].icon, '₸');
    assert.equal(calls[0].headers['X-Demo-Persona'], 'aigerim');
  });

  test('бэкенд не ответил → данные телефона', async () => {
    serve({});
    const before = store.balance('aigerim');
    assert.equal(await syncBank('aigerim'), false);
    assert.equal(store.balance('aigerim'), before);
    assert.equal(store.remote('aigerim'), null);
  });

  test('тумблер выключен → в сеть не ходим', async () => {
    serve({ 'GET /accounts': () => ({ status: 200, data: ACCOUNTS }) });
    store.setBackend(false);
    assert.equal(await syncBank('aigerim'), false);
    assert.equal(calls.length, 0);
  });

  test('перевод между счетами: preview → confirm с ключом идемпотентности', async () => {
    let confirmed: any = null;
    serve({
      'GET /accounts': () => ({ status: 200, data: ACCOUNTS }),
      'GET /operations': () => ({ status: 200, data: OPS }),
      'POST /transfers/preview': (b) => ({ status: 200, data: { previewId: 'pv1', amount: b.amount } }),
      'POST /transfers/confirm': (b) => {
        confirmed = b;
        return { status: 200, data: { status: 'DONE' } };
      }
    });
    await syncBank('aigerim');
    const r = await moveRemote('aigerim', { fromId: 'acc-kk', toId: 'acc-dep', amount: 100000 });
    assert.ok(r && r.ok);
    assert.equal(confirmed.previewId, 'pv1');
    assert.ok(confirmed.idempotencyKey);
  });

  test('не хватает денег → ошибка бэкенда, без отката на телефон', async () => {
    serve({ 'POST /transfers/preview': () => ({ status: 409, data: { code: 'INSUFFICIENT_FUNDS', message: 'Недостаточно средств' } }) });
    const r = await moveRemote('aigerim', { fromId: 'acc-kk', toId: 'acc-dep', amount: 9e9 });
    assert.ok(r && !r.ok);
    assert.equal(r && r.error, 'Недостаточно средств');
  });

  test('антифрод: решение риск-сервиса бэкенда с номером кейса', async () => {
    serve({
      'POST /fraud/check': () => ({
        status: 200,
        data: { caseId: 'frd_1', score: 92, status: 'HELD', reasons: [{ id: 'new_recipient', weight: 35, title: 'Новый получатель' }], trustedContact: '', message: '' }
      })
    });
    const fc = await fraudRemote(fraudCheck(scamTransfer('self')));
    assert.ok(fc);
    assert.equal(fc && fc.status, 'held');
    assert.equal(fc && fc.caseId, 'frd_1');
    assert.equal(calls[0].body.activeCall, true);
  });

  test('чат: markdown снят, источник передан', async () => {
    serve({ 'POST /chat': () => ({ status: 200, data: { content: '**Овердрафт** — это\n* лимит', source: 'AI' } }) });
    const r = await chatRemote([{ role: 'user', content: 'что такое овердрафт' }]);
    assert.deepEqual(r, { text: 'Овердрафт — это\n• лимит', source: 'AI' });
  });
});
