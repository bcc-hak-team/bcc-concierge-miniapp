import './runtime';

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { backendOn, request } from '../concierge/core/api';
import { profileFromOperations, estimatedMonthlyCashback } from '../concierge/core/analytics';
import { refreshLocalNotifications } from '../concierge/core/local-notifications';
import { store } from '../concierge/core/store';
import { personaById } from '../concierge/core/data';

const g = globalThis as any;
const originalRequest = g.my.request;

afterEach(() => {
  store.factoryReset();
  g.my.request = originalRequest;
});

test('офлайн-сборка не отправляет запросы к бэкенду', async () => {
  let calls = 0;
  g.my.request = () => { calls++; throw new Error('network must remain disabled'); };
  assert.equal(backendOn(), false);
  const result = await request('GET', '/health');
  assert.equal(result.error, 'offline-demo');
  assert.equal(calls, 0);
});

test('аналитика и оценка кешбэка считаются из ленты операций', () => {
  const profile = profileFromOperations(personaById('aigerim').feed);
  assert.equal(profile.opsCount, 10);
  assert.equal(profile.categories[0].category, 'delivery');
  assert.equal(profile.categories[0].count, 8);
  assert.equal(profile.categories[0].total, 48000);
  assert.equal(estimatedMonthlyCashback(profile), 260);
});

test('доставка создаёт персональный пуш только при согласии и с основаниями; повтор не дублирует', () => {
  store.setConsent(true);
  const first = refreshLocalNotifications('aigerim');
  const delivery = first.find((item) => item.rule === 'interest_cashback');
  assert.ok(delivery);
  assert.match(delivery.body, /8 заказов на 48 000 ₸ за 90 дней/);
  assert.match(delivery.body, /800 ₸ в месяц/);
  assert.ok(delivery.evidence.some((line) => line.indexOf('Доля от расходов по ленте:') === 0));
  assert.equal(refreshLocalNotifications('aigerim').filter((item) => item.rule === 'interest_cashback').length, 1);

  store.setHints(false);
  store.reset();
  assert.equal(refreshLocalNotifications('aigerim').length, 0);
});

test('операция с авиабилетами добавляет travel-push с маршрутом из события', () => {
  store.setConsent(true);
  const event = {
    id: 'trip-1', mode: 'b2c' as const, merchant: 'Air Astana', mcc: '4511', amount: 185000,
    currency: 'KZT' as const,
    receipt: { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2 }
  };
  const items = refreshLocalNotifications('aigerim', event);
  const travel = items.find((item) => item.rule === 'txn_travel');
  assert.ok(travel);
  assert.match(travel.title, /Вы любите путешествовать/);
  assert.ok(travel.evidence.some((line) => line.includes('ALA → IST · Стамбул')));
});

test('локальный прогноз бизнеса не пушит, если ожидаемое поступление закрывает дефицит', () => {
  store.setConsent(true);
  const event = {
    id: 'rent-1', mode: 'b2b' as const, merchant: 'Dostyk Plaza', mcc: '6513', amount: 950000,
    currency: 'KZT' as const, balanceAfter: 1190000, payroll: { amount: 1600000, inDays: 5 }, expectedIncome: 600000
  };
  assert.equal(refreshLocalNotifications('coffee', event).length, 0);
  const withoutExpected = Object.assign({}, event, { id: 'rent-2', expectedIncome: 0 });
  const push = refreshLocalNotifications('coffee', withoutExpected).find((item) => item.rule === 'txn_large');
  assert.ok(push);
  assert.match(push.body, /не хватит 410 000 ₸/);
  assert.ok(push.evidence.some((line) => line.includes('Ожидаемые поступления учтены: 0 ₸')));
});
