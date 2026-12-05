// M-11: карточка и ответы обоих P0-сценариев на казахском.
import './runtime';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { trText, pack } from '../concierge/core/i18n';
import { tripTurn } from '../concierge/core/trip-chat';

const NB = ' ';

test('факты, причины и услуги с бэкенда переводятся', () => {
  assert.equal(trText('Маршрут', 'kk'), 'Бағыт');
  assert.equal(trText('неизвестен', 'kk'), 'белгісіз');
  assert.equal(trText('Поездка ALA → IST на 2', 'kk'), 'Сапар ALA → IST, 2 адамға');
  assert.equal(trText('Не хватает 410' + NB + '000' + NB + '₸ на зарплату', 'kk'), 'Жалақыға 410' + NB + '000' + NB + '₸ жетпейді');
  assert.equal(trText('Страховка выезжающих на двоих', 'kk'), 'Шетелге шығушыларды сақтандыру, екі адамға');
  assert.equal(trText('Убрал страховку · итог 4' + NB + '990' + NB + '₸', 'kk'), 'Сақтандыруды алып тастадым · барлығы 4' + NB + '990' + NB + '₸');
  assert.equal(trText('Нет связи с банком. Ничего не списано, можно повторить.', 'kk'), 'Банкпен байланыс жоқ. Ештеңе есептен шығарылмады, қайталауға болады.');
  assert.equal(trText('Нужно добавить: 410' + NB + '000' + NB + '₸', 'kk'), 'Қосу керек: 410' + NB + '000' + NB + '₸');
  assert.equal(trText('Маршрут', 'ru'), 'Маршрут');
});

test('кнопки карточки есть на обоих языках', () => {
  const kk = pack('kk');
  ['goOn', 'askChat', 'hideKind', 'nowBalance', 'forecastAfter', 'expect1', 'remind', 'confirm'].forEach((k) => assert.ok(kk[k] && kk[k] !== k, k));
});

test('чат по карточке на казахском', () => {
  const d = {
    personaId: 'aigerim', momentId: '', route: 'ALA → IST', city: 'Стамбул', passengers: 2, merchant: 'Air Astana', mcc: '4511', amount: 185000,
    services: [{ id: 'insurance', title: 'Страховка выезжающих на двоих', price: 5000, note: '' }, { id: 'esim', title: 'eSIM Турция, 7 дней', price: 4990, note: '' }],
    selected: ['insurance', 'esim'], version: 1, status: 'shown' as const, skipped: 6
  };
  assert.equal(tripTurn('сақтандыру бар, интернет қалдыр', d, 'kk')!.text, 'eSIM-ді қалдырдым. Барлығы 4' + NB + '990' + NB + '₸.');
  assert.match(tripTurn('неге?', d, 'kk')!.text, /тест түбіртегінен/);
});
