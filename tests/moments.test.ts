// AI-момент с бэкенда (FastAPI /moments) на настоящих ответах сервера с GPT:
// решение, источники, пакет, уточнение моделью и прогноз AI-CFO.
import './runtime';

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { conciergeCall, connect, chat } from '../concierge/core/backend';
import { createMoment, refineMoment, toOutcome } from '../concierge/core/moment-api';
import type { PaymentEvent } from '../concierge/core/engine';

const F = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'concierge-moments.json'), 'utf8'));
const B = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'concierge-backend.json'), 'utf8'));
const TR = { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2 };
const EV: PaymentEvent = { id: 'op-fx1', mode: 'b2c', merchant: 'Air Astana', mcc: '4511', amount: 185000, currency: 'KZT', receipt: TR };

function online(extra: Record<string, (body: any) => any>): any[] {
  const calls: any[] = [];
  conciergeCall.mock((p: any) => {
    calls.push(p);
    const key = p.method + ' ' + p.path.split('?')[0];
    if (key === 'GET /health') return { body: B.health };
    if (key === 'POST /setup') return { body: { ok: true } };
    if (key === 'GET /state') return { body: B.state };
    const h = extra[key];
    if (!h) throw new Error('нет маршрута ' + key);
    return { body: h(p.body) };
  });
  return calls;
}

describe('AI-момент с бэкенда', () => {
  afterEach(() => conciergeCall.mockReset());

  test('S-01: решение бэкенда → карточка 9 990 ₸ с источниками, уточнение GPT → 4 990 ₸', async () => {
    const calls = online({ 'POST /moments': () => F.s01, ['POST /moments/' + F.s01.moment.id + '/refine']: () => F.refine });
    await connect('aigerim');
    const m = await createMoment('aigerim', EV);
    const body = calls.filter((c) => c.path === '/moments')[0].body;
    assert.deepEqual(body.receipt, TR);
    assert.deepEqual(Object.keys(body.prefs).sort(), ['categories_off', 'consent', 'hidden', 'hints_on', 'shown_this_week', 'weekly_limit']);
    assert.equal(body.decision, undefined); // готовое решение не передаём
    const o = toOutcome(m!, EV);
    assert.equal(o.decision.kind, 'show');
    assert.deepEqual(o.services.map((s) => [s.id, s.price]), [['insurance', 5000], ['esim', 4990]]);
    assert.deepEqual(o.decision.facts.map((f) => f.source), ['operation', 'receipt', 'receipt', 'catalog']);
    assert.deepEqual(o.tools.map((t) => t.name), ['trip_catalog']);
    const r = await refineMoment('aigerim', m!.id, 'Полис уже есть, оставь интернет', 1);
    assert.ok(r && !('error' in r));
    const ok = r as any;
    assert.equal(ok.source, 'live');
    assert.deepEqual(ok.moment.selected, ['esim']);
    assert.equal(ok.moment.total, 4990);
  });

  test('S-02: тот же платёж без квитанции — промолчать, видно, чего не хватило', async () => {
    online({ 'POST /moments': () => F.s02 });
    await connect('aigerim');
    const m = await createMoment('aigerim', { ...EV, id: 'op-fx2', receipt: undefined });
    const o = toOutcome(m!, EV);
    assert.equal(o.decision.kind, 'skip');
    assert.equal(o.services.length, 0);
    assert.deepEqual(m!.decision.missing, ['Маршрут (тестовая квитанция)']);
    assert.equal(o.decision.facts.filter((f) => f.label === 'Маршрут')[0].value, 'неизвестен');
  });

  test('S-03: кофейня — остаток 1 190 000, прогноз −410 000, отдельно', async () => {
    online({ 'POST /moments': () => F.s03 });
    await connect('coffee');
    const m = await createMoment('coffee', { id: 'op-fx3', mode: 'b2b', merchant: 'ТРЦ Dostyk Plaza', mcc: '6513', amount: 950000, currency: 'KZT' });
    const o = toOutcome(m!, EV);
    assert.equal(o.decision.kind, 'show');
    assert.deepEqual([o.forecast!.balance, o.forecast!.after, o.forecast!.deficit], [1190000, -410000, 410000]);
    assert.ok(m!.forecast_view!.warning);
  });

  test('чат из карточки: moment_id уходит на бэкенд, черновик возвращается', async () => {
    const after = { ...F.s01.moment, selected: ['esim'], total: 4990, version: 2 };
    const calls = online({
      'POST /chat': () => ({ reply: { text: 'Оставил eSIM. Итого 4 990 ₸.', follow: [] }, source: 'llm', tools: [{ name: 'moment_refine', ms: 900, ok: true, source: 'live' }], moment: after })
    });
    await connect('aigerim');
    const a = await chat('aigerim', 'Полис уже есть, оставь интернет', F.s01.moment.id);
    const body = calls.filter((c) => c.path === '/chat')[0].body;
    assert.equal(body.moment_id, F.s01.moment.id);
    assert.equal(a!.refineSource, 'live');
    assert.deepEqual(a!.moment!.selected, ['esim']);
  });

  test('сеть пропала — null, главная уходит на локальный конвейер', async () => {
    online({});
    await connect('aigerim');
    conciergeCall.mockReset();
    conciergeCall.mock(() => {
      throw new Error('offline');
    });
    assert.equal(await createMoment('aigerim', EV), null);
  });
});
