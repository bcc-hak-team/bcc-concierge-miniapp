import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStatementCsv } from '../concierge/core/statement';
import { profileFromOperations } from '../concierge/core/analytics';
import { store } from '../concierge/core/store';

test('CSV-выписка разбирается локально: дата, merchant, MCC и сумма', () => {
  const rows = parseStatementCsv('date,merchant,amount,mcc\n2026-12-01,Glovo,-6400,5814\n2026-12-02,Зарплата,250000,');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'Glovo');
  assert.equal(rows[0].mcc, '5814');
  assert.equal(rows[0].amount, -6400);
  assert.equal(rows[1].amount, 250000);
  const profile = profileFromOperations(rows);
  assert.equal(profile.opsCount, 1);
  assert.equal(profile.incomeTotal, 250000);
});

test('TSV с quoted merchant и денежным форматом разбирается', () => {
  const rows = parseStatementCsv('Дата\tОписание\tСумма\n01.12.2026\t"Кофейня; центр"\t−12 500 ₸');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Кофейня; центр');
  assert.equal(rows[0].amount, -12500);
});

test('неподдерживаемый заголовок не создаёт фиктивные операции', () => {
  assert.deepEqual(parseStatementCsv('foo,bar\na,b'), []);
});

test('импорт добавляет операции в локальную ленту, не меняя баланс и не дублируя ID', () => {
  store.factoryReset();
  const before = store.balance('aigerim');
  const rows = parseStatementCsv('date,merchant,amount\n2026-12-01,Glovo,-6400', 'test-import');
  assert.equal(store.importOperations('aigerim', rows), 1);
  assert.equal(store.importOperations('aigerim', rows), 0);
  assert.equal(store.feed('aigerim')[0].title, 'Glovo');
  assert.equal(store.balance('aigerim'), before);
  store.factoryReset();
});
