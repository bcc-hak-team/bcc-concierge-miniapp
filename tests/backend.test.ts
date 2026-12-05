// Клиент бэкенда консьержа на настоящих ответах FastAPI (фикстура снята с
// server/concierge-fastapi): офлайн без бэкенда, счета и лента в store,
// ответы чата, черновик и его подтверждение, ошибки 409 и антифрод.
import './runtime';

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { conciergeCall, probe, isOnline, connect, chat, action, confirmDraft, sessionId, toAnswer } from '../concierge/core/backend';
import { store } from '../concierge/core/store';

const F = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'concierge-backend.json'), 'utf8'));
const NB = ' ';

interface Call {
  method: string;
  path: string;
  body?: any;
}

/** Маршрутизатор вместо сети: путь → ответ из фикстуры. */
function serve(routes: Record<string, (c: Call) => { body: unknown; status?: number }>): Call[] {
  const calls: Call[] = [];
  conciergeCall.mock((p: Call) => {
    calls.push(p);
    const key = p.method + ' ' + p.path.split('?')[0];
    const h = routes[key];
    if (!h) throw new Error('нет маршрута ' + key);
    return h(p);
  });
  return calls;
}

const ONLINE = {
  'GET /health': () => ({ body: F.health }),
  'POST /setup': () => ({ body: { ok: true } }),
  'GET /state': () => ({ body: F.state })
};

describe('бэкенд консьержа', () => {
  afterEach(() => {
    conciergeCall.mockReset();
  });

  test('бэкенд не ответил — офлайн: чат и кнопки возвращают null, данные телефона на месте', async () => {
    conciergeCall.mock(() => {
      throw new Error('ECONNREFUSED');
    });
    assert.equal(await probe(), false);
    assert.equal(isOnline(), false);
    assert.equal(await connect('coffee'), false);
    assert.equal(await chat('coffee', 'Мои доходы'), null);
    assert.equal(store.accounts('coffee')[0].name, 'Бизнес-счёт');
    assert.equal(store.balance('coffee'), 2140000);
  });

  test('connect: сессия своя на профиль, счета и лента приходят в store без истории hist-*', async () => {
    const calls = serve(ONLINE);
    assert.equal(await connect('coffee'), true);
    assert.equal(isOnline(), true);
    const setup = calls.filter((c) => c.path === '/setup')[0];
    assert.equal(setup.body.persona, 'coffee');
    assert.equal(setup.body.session_id, sessionId('coffee'));
    assert.notEqual(sessionId('coffee'), sessionId('aigerim'));
    const accs = store.accounts('coffee');
    assert.deepEqual(accs.map((a) => a.id), ['main', 'bizcard', 'overnight']);
    assert.equal(accs[0].balance, 2140000);
    assert.equal(accs[1].tone, 'green');
    assert.equal(accs[2].rate, 13.5);
    const feed = store.feed('coffee');
    assert.ok(feed.length > 0 && feed.every((o) => o.id.indexOf('hist-') !== 0));
    assert.ok(feed.every((o) => !!o.at));
  });

  test('ответ чата: текст, кнопки с периодом, отчёт; «не понял» помечен для локальных сценариев', async () => {
    serve({ ...ONLINE, 'POST /chat': (c) => ({ body: /анекдот/.test(c.body.message) ? F.chat_unknown : F.chat_income }) });
    await connect('coffee');
    const a = await chat('coffee', 'Мои доходы');
    assert.ok(a);
    assert.match(a!.text, new RegExp('поступило 3' + NB + '485' + NB + '000'));
    assert.deepEqual(a!.follow.map((f) => [f.id, f.period]), [['income.ops', 'cur'], ['income.compare', 'cur']]);
    assert.equal(a!.unknown, false);
    assert.equal((await chat('coffee', 'расскажи анекдот'))!.unknown, true);
  });

  test('счета к оплате приходят строками, варианты билетов — карточками', async () => {
    serve({ ...ONLINE, 'POST /chat': () => ({ body: F.chat_bills }), 'POST /action': () => ({ body: F.action_air }) });
    await connect('coffee');
    const bills = await chat('coffee', 'покажи счета к оплате');
    assert.equal(bills!.rows!.length, 4);
    assert.match(bills!.rows![0].sub, /^До 10 декабря/);
    const air = await action('coffee', 'ticket.air', 'cur', 'Авиабилеты');
    assert.deepEqual(air!.options!.map((o) => o.id), ['air-kc851', 'air-dv705', 'air-fs7123']);
    assert.equal(air!.options![1].priceText, '29' + NB + '500' + NB + '₸');
  });

  test('после рестарта API пропавшую сессию восстанавливаем перед действием', async () => {
    let missing = false;
    let failAction = true;
    const calls = serve({
      ...ONLINE,
      'GET /state': () => missing
        ? { body: { ok: false, error: { code: 'unknown_session', message: 'Вызовите POST /setup' } }, status: 404 }
        : { body: F.state },
      'POST /setup': () => {
        missing = false;
        return { body: { ok: true } };
      },
      'POST /action': () => {
        if (failAction) {
          failAction = false;
          missing = true;
          return { body: { ok: false, error: { code: 'unknown_session', message: 'Вызовите POST /setup' } }, status: 404 };
        }
        return { body: F.action_air };
      }
    });
    await connect('flowers');
    const a = await action('flowers', 'ticket.air', 'cur', 'Авиабилеты');
    assert.ok(a && a.options && a.options.length > 0);
    assert.equal(calls.filter((c) => c.path === '/setup').length, 2);
    assert.equal(calls.filter((c) => c.path === '/action').length, 2);
  });

  test('выбор варианта → черновик; подтверждение проводит бэкенд и обновляет баланс', async () => {
    let state = F.state;
    const calls = serve({
      ...ONLINE,
      'GET /state': () => ({ body: state }),
      'POST /action': () => ({ body: F.pick }),
      ['POST /drafts/' + F.pick.reply.deal.draft_id + '/confirm']: () => {
        state = F.state_after;
        return { body: F.confirm_ok };
      }
    });
    await connect('coffee');
    const pick = await action('coffee', 'pick', 'cur', 'SCAT', 'air-dv705');
    const deal = pick!.deal!;
    assert.equal(deal.draftId, F.pick.reply.deal.draft_id);
    assert.equal(deal.amount, 29500);
    assert.equal(deal.kind, 'air');
    assert.equal(store.balance('coffee'), 2140000); // до подтверждения ничего не списано
    const pickCall = calls.filter((c) => c.path === '/action')[0];
    assert.equal(pickCall.body.option_id, 'air-dv705');
    const r = await confirmDraft('coffee', deal.draftId!, false);
    assert.equal(r.ok, true);
    assert.match(r.code, /^DEMO-AIR-/);
    assert.equal(store.balance('coffee'), 2140000 - 29500);
  });

  test('409 от бэкенда — понятная ошибка, деньги не двигаются', async () => {
    serve({ ...ONLINE, 'POST /drafts/x/confirm': () => ({ body: F.confirm_409.body, status: 409 }) });
    await connect('coffee');
    const r = await confirmDraft('coffee', 'x', false);
    assert.equal(r.ok, false);
    assert.match(r.error, /Не хватает денег/);
    assert.equal(isOnline(), true); // ошибка бизнеса не выключает бэкенд
  });

  test('антифрод бэкенда: перевод остановлен, черновика нет', async () => {
    serve({ ...ONLINE, 'GET /state': () => ({ body: F.state }), 'POST /chat': () => ({ body: F.chat_scam }) });
    await connect('aigerim');
    const a = await chat('aigerim', 'переведи 400 тысяч на безопасный счёт');
    assert.ok(a!.blocked && /безопасный счёт/.test(a!.blocked));
    assert.equal(a!.deal, undefined);
  });

  test('сеть пропала посреди разговора — дальше офлайн', async () => {
    serve(ONLINE);
    await connect('coffee');
    conciergeCall.mockReset();
    conciergeCall.mock(() => {
      throw new Error('offline');
    });
    assert.equal(await chat('coffee', 'Мои доходы'), null);
    assert.equal(isOnline(), false);
  });
});

describe('депозит с бэкенда', () => {
  test('варианты вклада — карточками, черновик открытия — сделка deposit', () => {
    const opt = { id: 'dep-term-12-550000', kind: 'deposit', title: 'Депозит «Срочный» · 16,5%', sub: '550 000 ₸ на 12 месяцев', price: 95000, price_text: '+95 000 ₸', badge: 'Выгоднее' };
    const base = { text: 'x', follow: [], rows: null, deal: null, report: null, accounts: null, bills: null, blocked: null };
    const offers = toAnswer('aigerim', { source: 'llm', reply: { ...base, options: [opt] } } as any);
    assert.equal(offers.options![0].kind, 'deposit');
    assert.equal(offers.options![0].priceText, '+95 000 ₸');
    const draft = { draft_id: 'dr_1', type: 'deposit_open', kind: 'deposit', title: 'Открытие депозита', lines: ['Депозит «Срочный» · 16,5%'], amount: 550000, amount_text: '550 000 ₸', cta: 'Открыть депозит · 550 000 ₸', status: 'pending', risk: false, risk_reasons: [], result: null };
    const deal = toAnswer('aigerim', { source: 'llm', reply: { ...base, options: null, deal: draft } } as any).deal!;
    assert.equal(deal.kind, 'deposit');
    assert.equal(deal.draftId, 'dr_1');
    assert.equal(deal.cta, 'Открыть депозит · 550 000 ₸');
  });
});

describe('уснувший бэкенд (Render)', () => {
  afterEach(() => conciergeCall.mockReset());

  test('быстрая проверка не дождалась — фоновое пробуждение включает бэкенд и зовёт подписчиков', async () => {
    const { onOnline } = await import('../concierge/core/backend');
    // сначала «сеть пропала», чтобы сбросить состояние прошлых тестов
    conciergeCall.mock(() => {
      throw new Error('offline');
    });
    await chat('coffee', 'x');
    conciergeCall.mockReset();
    let woke = 0;
    const off = onOnline(() => woke++);
    conciergeCall.mockPush(() => {
      throw new Error('timeout');
    });
    conciergeCall.mock(() => ({ body: F.health }));
    assert.equal(await probe(), false);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(isOnline(), true);
    assert.equal(woke, 1);
    off();
  });
});
