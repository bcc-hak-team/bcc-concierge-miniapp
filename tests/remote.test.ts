// Связка консьержа с бэкендом: ответы → store, отказ → откат на телефон.
import './runtime';

import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { store } from '../concierge/core/store';
import { syncBank, syncTransactionsRemote, moveRemote, fraudRemote, chatRemote, eventRemote, refineRemote, confirmRemote, rulesRemote, historyRemote, pushesRemote, pushMark, pushUrl } from '../concierge/core/remote';
import { fraudCheck, scamTransfer } from '../concierge/core/fraud';
import { parseMove } from '../concierge/core/accounts';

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
    assert.deepEqual(store.accounts('aigerim').map((a) => a.id), ['main', 'saving']);
    assert.deepEqual(store.accounts('aigerim').map((a) => a.remoteId), ['acc-kk', 'acc-dep']);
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
    const r = await moveRemote('aigerim', { fromId: 'main', toId: 'saving', amount: 100000 });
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

  test('чат: сохраняет структурированное предложение бэкенда', async () => {
    const offer = {
      productId: 'dep-champion', productName: 'Депозит «Чемпион»', category: 'deposits', badge: 'Гибкий',
      headline: 'Открытие нового депозита', ctaLabel: 'Открыть «Чемпион»', estimatedBenefit: '+11 925 ₸ за 12 мес',
      rateOrBonus: 'до 15,0% ГЭСВ', reason: 'Свободный потенциал 26 500 ₸/мес', suggestedAmount: 79500,
      suggestedTerm: 12, targetTab: 'services', prefill: { productId: 'dep-champion', amount: 79500, termMonths: 12, purpose: 'Депозит «Чемпион»' }
    };
    serve({ 'POST /chat': () => ({ status: 200, data: { text: 'Ответ API', source: 'live', tag: 'offer', offer } }) });
    const r = await chatRemote([{ role: 'user', content: 'Открой депозит' }]);
    assert.deepEqual(r, { text: 'Ответ API', source: 'live', tag: 'offer', offer });
  });
});

describe('конвейер решения на бэкенде', () => {
  beforeEach(() => {
    store.factoryReset();
    store.setPersona('aigerim');
    store.setConsent(true);
  });
  afterEach(() => {
    g.my.request = realRequest;
  });

  const RUN = {
    id: 'run_1',
    decision: {
      kind: 'show',
      category: 'travel',
      key: 'travel:ALA-IST',
      reason: 'Поездка ALA → IST на 2',
      facts: [{ label: 'Маршрут', value: 'ALA → IST, Стамбул', source: 'receipt', ok: true }, { label: 'X', value: 'y', source: 'weird', ok: true }]
    },
    services: [
      { id: 'insurance', title: 'Страховка', price: 5000, note: '' },
      { id: 'esim', title: 'eSIM', price: 4990, note: '' }
    ],
    selected: ['insurance', 'esim'],
    tools: [{ name: 'trip_catalog', input: '{}', output: 'services=2', ms: 1 }],
    version: 1,
    total: 9990,
    source: 'live',
    ms: 3
  };

  test('событие: сначала настройки (согласие), потом сырые факты без готового ответа', async () => {
    let settings: any = null;
    let ev: any = null;
    serve({
      'POST /settings': (b) => {
        settings = b;
        return { status: 200, data: b };
      },
      'POST /events': (b) => {
        ev = b;
        return { status: 200, data: RUN };
      }
    });
    const event = { id: 'op-1', mode: 'b2c' as const, merchant: 'Air Astana', mcc: '4511', amount: 185000, currency: 'KZT' as const, receipt: { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2 } };
    const rr = await eventRemote(event, 'aigerim');
    assert.equal(settings.consent, true);
    assert.equal(ev.opId, 'op-1');
    assert.equal(ev.decision, undefined);
    assert.ok(rr);
    assert.equal(rr && rr.runId, 'run_1');
    assert.equal(rr && rr.decision.kind, 'show');
    assert.equal(rr && rr.decision.facts[1].source, 'operation');
    assert.equal(rr && rr.source, 'live');
  });

  test('уточнение и подтверждение идут в тот же прогон', async () => {
    serve({
      'POST /refine': (b) => ({ status: 200, data: { runId: b.runId, version: 2, action: 'apply', selected: ['esim'], total: 4990, note: 'Состав обновлён моделью', source: 'live' } }),
      'POST /runs/run_1/confirm': (b) => ({ status: 200, data: { runId: 'run_1', version: b.version, total: 4990, receiptNo: 'BCC-777', note: 'Тестовая квитанция', repeat: false } })
    });
    const rf = await refineRemote('run_1', 'Полис уже есть, оставь интернет', ['insurance', 'esim']);
    assert.ok(rf && rf.r.kind === 'apply');
    assert.deepEqual(rf && rf.r.kind === 'apply' ? rf.r.selected : [], ['esim']);
    assert.equal(rf && rf.version, 2);
    const cr = await confirmRemote('run_1', 2, 'BCC-1');
    assert.equal(cr && cr.receiptNo, 'BCC-777');
    assert.equal(calls[1].body.orderId, 'BCC-1');
  });

  test('«это убери» → вопрос от бэкенда', async () => {
    serve({ 'POST /refine': () => ({ status: 200, data: { action: 'clarify', question: 'Что убрать: страховку или eSIM?', version: 1, total: 9990, source: 'live' } }) });
    const rf = await refineRemote('run_1', 'это убери', ['insurance', 'esim']);
    assert.ok(rf && rf.r.kind === 'clarify');
  });

  test('правила и история с бэкенда', async () => {
    serve({
      'GET /rules': () => ({ status: 200, data: { rules: [{ id: 'r9', text: 'Такси до 5 000 ₸', what: 'Такси', limit: 5000, when: 'всегда', on: true }] } }),
      'GET /history': () => ({ status: 200, data: { history: [{ id: '1', at: '12:00:00', mode: 'b2c', kind: 'done', title: 'Пакет поездки', lines: [], amount: 4990 }, { id: '2', at: '', mode: 'b2c', kind: 'weird', title: '', lines: [], amount: 0 }] } })
    });
    const rules = await rulesRemote();
    assert.equal(rules && rules[0].limit, 5000);
    const h = await historyRemote();
    assert.equal(h && h.length, 1);
    assert.equal(h && h[0].id, 'srv-1');
  });
});

describe('счета бэкенда и разбор фраз', () => {
  afterEach(() => {
    g.my.request = realRequest;
  });

  test('«переведи 100 тысяч с карты на депозит» находит счета бэкенда', async () => {
    store.factoryReset();
    store.setPersona('aigerim');
    serve({
      'GET /accounts': () => ({
        status: 200,
        data: {
          accounts: [
            { id: 'acc-aig-pay', kind: 'card', name: '#bccpay', last4: '8812', brand: 'Visa', balance: 110000 },
            { id: 'acc-aig-kk', kind: 'card', name: '#картакарта', last4: '4417', brand: 'BCC', balance: 425300 },
            { id: 'acc-aig-dep', kind: 'deposit', name: 'Депозит «Накопительный» 14%', last4: '7054', brand: 'BCC', balance: 1000000, rate: 14 }
          ]
        }
      }),
      'GET /operations': () => ({ status: 200, data: OPS })
    });
    await syncBank('aigerim');
    const list = store.accounts('aigerim');
    assert.equal(list[0].id, 'main');
    assert.equal(list[0].remoteId, 'acc-aig-kk');
    assert.equal(store.balance('aigerim'), 425300);
    const m = parseMove('Переведи 100 тысяч с карты на депозит', list);
    assert.deepEqual(m, { fromId: 'main', toId: 'saving', amount: 100000 });
    // На бэкенд уходят его id
    let pv: any = null;
    serve({
      'POST /transfers/preview': (b) => {
        pv = b;
        return { status: 200, data: { previewId: 'pv1' } };
      },
      'POST /transfers/confirm': () => ({ status: 200, data: {} }),
      'GET /accounts': () => ({ status: 200, data: { accounts: [] } })
    });
    await moveRemote('aigerim', m as any);
    assert.equal(pv.fromId, 'acc-aig-kk');
    assert.equal(pv.toId, 'acc-aig-dep');
  });
});

describe('персональные уведомления', () => {
  beforeEach(() => {
    store.factoryReset();
    store.setPersona('aigerim');
  });
  afterEach(() => {
    g.my.request = realRequest;
  });

  const PUSH = { id: 'psh_1', kind: 'transaction', rule: 'txn_income', title: 'Зарплата пришла: +890 000 ₸', body: '…', evidence: ['Зачисление 03.12: 890 000 ₸'], source: 'operation:op-3', target: 'money', cta: 'Отложить', priority: 80, createdAt: '2026-12-04T10:00:00Z' };

  test('синхронизирует транзакции персоны с MCC, датой и счётом', async () => {
    let payload: any = null;
    serve({ 'POST /transactions/sync': (b) => { payload = b; return { status: 200, data: { accepted: 3 } }; } });
    assert.equal(await syncTransactionsRemote('aigerim'), true);
    assert.ok(payload.transactions.length >= 3);
    assert.equal(payload.transactions[0].merchant, 'Glovo');
    assert.equal(payload.transactions[0].mcc, '5814');
    assert.equal(payload.transactions[0].amount, -6400);
    assert.ok(payload.transactions[0].at);
    assert.equal(payload.transactions[0].accountId, 'main');
  });

  test('передаёт на бэкенд фактическую ленту, включая новую операцию', async () => {
    store.setRemote('aigerim', [], [{ id: 'sim-op-1', title: 'Новый магазин', subtitle: 'Покупка · MCC 5814', amount: -3900, mcc: '5814', at: '2026-12-04T10:00:00Z', accountId: 'main', icon: 'Н' }]);
    let payload: any = null;
    serve({ 'POST /transactions/sync': (b) => { payload = b; return { status: 200, data: { accepted: 1 } }; } });

    assert.equal(await syncTransactionsRemote('aigerim'), true);
    assert.deepEqual(payload.transactions, [{ id: 'aigerim:sim-op-1', merchant: 'Новый магазин', mcc: '5814', amount: -3900, at: '2026-12-04T10:00:00Z', accountId: 'main' }]);
  });

  test('уведомления с основаниями; без оснований — отбрасываются', async () => {
    serve({ 'GET /pushes': () => ({ status: 200, data: { pushes: [PUSH, { ...PUSH, id: 'psh_2', evidence: [] }, { ...PUSH, id: 'psh_3', readAt: '2026-12-04T11:00:00Z' }], unread: 2 } }) });
    const inbox = await pushesRemote();
    assert.ok(inbox);
    assert.deepEqual(inbox && inbox.pushes.map((p) => p.id), ['psh_1', 'psh_3']);
    assert.equal(inbox && inbox.unread, 1);
    assert.equal(pushUrl('money'), '/concierge/pages/money/index');
  });

  test('старый бэкенд без /pushes (заглушка 200) → null, а не пустые входящие', async () => {
    serve({ 'GET /pushes': () => ({ status: 200, data: { name: 'Финансовый ассистент', status: 'ok' } }) });
    assert.equal(await pushesRemote(), null);
  });

  test('нет согласия → причина от бэкенда', async () => {
    serve({ 'GET /pushes': () => ({ status: 200, data: { pushes: [], unread: 0, reason: 'Нет согласия на персональные подсказки' } }) });
    const inbox = await pushesRemote();
    assert.equal(inbox && inbox.reason, 'Нет согласия на персональные подсказки');
  });

  test('нажатие на уведомление уходит в аналитику', async () => {
    serve({ 'POST /pushes/psh_1/open': () => ({ status: 200, data: PUSH }) });
    assert.equal(await pushMark('psh_1', 'open'), true);
    assert.equal(calls[0].url, '/pushes/psh_1/open');
  });
});
