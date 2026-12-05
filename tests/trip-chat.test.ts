// Чат по карточке поездки без бэкенда (demo): тот же черновик и те же суммы, что на бэкенде.
import './runtime';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { tripTurn } from '../concierge/core/trip-chat';
import type { TripDraft } from '../concierge/core/trip-chat';
import { store } from '../concierge/core/store';

const NB = ' ';
const draft = (over: Partial<TripDraft> = {}): TripDraft => ({
  personaId: 'aigerim', momentId: '', route: 'ALA → IST', city: 'Стамбул', passengers: 2, merchant: 'Air Astana', mcc: '4511', amount: 185000,
  services: [
    { id: 'insurance', title: 'Страховка выезжающих на двоих', price: 5000, note: '2' + NB + '500' + NB + '₸ × 2' },
    { id: 'esim', title: 'eSIM Турция, 7 дней', price: 4990, note: 'интернет 10 ГБ' }
  ],
  selected: ['insurance', 'esim'], version: 1, status: 'shown', skipped: 6, ...over
});

describe('Чат по карточке поездки (demo)', () => {
  test('проверочный диалог: почему → полис есть → вернули вручную → сколько', () => {
    const d = draft();
    const why = tripTurn('Почему мне это предложили?', d)!;
    assert.match(why.text, /из тестовой квитанции/);
    assert.match(why.text, /из тестового каталога/);
    assert.match(why.text, /ALA → IST/);
    const net = tripTurn('Полис уже есть, оставь интернет', d)!;
    assert.equal(net.text, 'Оставил eSIM. Итого 4' + NB + '990' + NB + '₸.');
    assert.deepEqual(net.selected, ['esim']);
    // клиент вернул страховку галочкой на карточке
    const back = draft({ selected: ['insurance', 'esim'], version: 3 });
    const sum = tripTurn('А сколько теперь?', back)!;
    assert.ok(sum.text.endsWith('Итого 9' + NB + '990' + NB + '₸.'));
    assert.equal(sum.selected, undefined);
  });

  test('расплывчатое «убери это» — одно уточнение, выбор не меняется', () => {
    const r = tripTurn('убери это', draft())!;
    assert.match(r.text, /^Что убрать/);
    assert.equal(r.selected, undefined);
  });

  test('оформить из чата нельзя, после оформления состав не меняется', () => {
    assert.match(tripTurn('Оформи пакет', draft())!.text, /кнопкой «Оформить» в карточке/);
    const late = tripTurn('убери страховку', draft({ status: 'confirmed' }))!;
    assert.match(late.text, /уже оформлен/);
    assert.equal(late.selected, undefined);
  });

  test('не про карточку — обычный чат', () => {
    assert.equal(tripTurn('а в октябре?', draft()), null);
  });

  test('черновик привязан к профилю: бизнес не видит поездку', () => {
    store.setTripDraft(draft());
    assert.ok(store.tripDraft('aigerim'));
    assert.equal(store.tripDraft('coffee'), null);
    store.setTripDraft(null);
  });
});
