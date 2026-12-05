import './runtime';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personaById } from '../concierge/core/data';
import { chatData, starters, allQuestions, run, interpret, fallback } from '../concierge/core/chat-flow';
import type { ChatState, Intent } from '../concierge/core/chat-flow';

const NOW = new Date(2026, 11, 5, 12, 0, 0);

function biz(id = 'coffee') {
  const p = personaById(id);
  return chatData(p, p.feed.slice(), p.balance, p.balance, NOW);
}

function runIntent(i: Intent, d: ReturnType<typeof biz>) {
  assert.equal(i.kind, 'run');
  if (i.kind !== 'run') throw new Error('not run');
  return { id: i.id, period: i.period, answer: run(i.id, i.period, d) };
}

test('бизнес: «Мои доходы» → сумма поступлений за 30 дней и два крупных источника', () => {
  const d = biz();
  const r = runIntent(interpret('Мои доходы', { period: 'cur' }, d), d);
  assert.equal(r.id, 'income');
  assert.equal(r.period, 'cur');
  // 612 000 из ленты + история за 30 дней
  assert.match(r.answer.text, /^За последние 30 дней, с 6 ноября по 5 декабря, на счёт поступило 3 485 000 ₸\./);
  assert.match(r.answer.text, /«Эквайринг POS» \(2 745 000 ₸\) и «Kaspi QR → счёт» \(390 000 ₸\)/);
  assert.doesNotMatch(r.answer.text, /прибыл/i);
  assert.deepEqual(r.answer.follow.map((f) => f.label), ['Показать поступления', 'Сравнить с прошлым месяцем']);
});

test('критерий готовности: «Мои доходы» → «а за прошлый месяц?» → «Показать поступления»', () => {
  const d = biz();
  let state: ChatState = { period: 'cur' };
  const first = runIntent(interpret('Мои доходы', state, d), d);
  state = { last: first.answer.last, period: first.answer.period };

  const second = runIntent(interpret('а за прошлый месяц?', state, d), d);
  assert.equal(second.id, 'income');
  assert.equal(second.period, 'prev');
  assert.match(second.answer.text, /^За предыдущие 30 дней, с 7 октября по 5 ноября, на счёт поступило 2 547 000 ₸/);
  state = { last: second.answer.last, period: second.answer.period };

  // кнопка «Показать поступления» под вторым ответом несёт период prev
  const btn = second.answer.follow[0];
  assert.equal(btn.id, 'income.ops');
  assert.equal(btn.period, 'prev');
  const list = run(btn.id, btn.period || 'cur', d);
  assert.ok(list.rows && list.rows.length === 6);
  assert.ok(list.rows!.every((r) => r.plus));
  assert.match(list.text, /с 7 октября по 5 ноября: 6 операций на 2 547 000 ₸/);
  assert.ok(list.rows!.every((r) => /(октября|ноября)/.test(r.sub)));

  // набранная фраза без периода держит период из контекста
  const typed = runIntent(interpret('покажи поступления', state, d), d);
  assert.equal(typed.id, 'income.ops');
  assert.equal(typed.period, 'prev');
});

test('разные формулировки, регистр, пунктуация и опечатки ведут в один сценарий', () => {
  const d = biz();
  const s: ChatState = { period: 'cur' };
  const phrases = ['Мои доходы', 'МОИ ДОХОДЫ!!!', 'сколько пришло', 'Поступления за месяц', 'мои дохды', 'сколько поступило за месяц?', 'выручка', 'кірістер'];
  phrases.forEach((p) => {
    const i = interpret(p, s, d);
    assert.equal(i.kind, 'run', p);
    if (i.kind === 'run') assert.equal(i.id, 'income', p);
  });
  ['мои расходы', 'Мои траты', 'на что больше всего потратили?', 'расходы за месяц', 'рассходы'].forEach((p) => {
    const i = interpret(p, s, d);
    assert.equal(i.kind === 'run' && i.id, 'spend', p);
  });
});

test('«а за прошлый месяц?» без темы — уточняющий вопрос, «Покажи деньги» — выбор остаток/поступления', () => {
  const d = biz();
  const noTopic = interpret('а за прошлый месяц?', { period: 'cur' }, d);
  assert.equal(noTopic.kind, 'clarify');
  const money = interpret('Покажи деньги', { period: 'cur' }, d);
  assert.equal(money.kind, 'clarify');
  if (money.kind === 'clarify') {
    assert.deepEqual(money.answer.follow.map((f) => f.label), ['Остаток', 'Поступления']);
    assert.equal(run(money.answer.follow[0].id, 'cur', d).text, 'На бизнес-счёте сейчас 2 140 000 ₸.');
  }
});

test('сравнение и зарплата считаются из данных профиля', () => {
  const d = biz();
  const cmp = run('income.compare', 'cur', d);
  assert.match(cmp.text, /на 938 000 ₸ \(37%\) больше/);
  const pay = runIntent(interpret('хватит ли денег на зарплату?', { period: 'cur' }, d), d);
  assert.equal(pay.id, 'payroll');
  assert.match(pay.answer.text, /^Да, хватает\. Зарплата 1 600 000 ₸ через 5 дней/);
  const profit = runIntent(interpret('какая прибыль?', { period: 'cur' }, d), d);
  assert.equal(profit.id, 'profit');
  assert.match(profit.answer.text, /не прибыль/);
});

test('нет операций в периоде и нет истории для сравнения — так и говорим', () => {
  const p = personaById('coffee');
  const empty = chatData({ ...p, id: 'nobody' }, [], 0, 0, NOW);
  assert.match(run('income', 'cur', empty).text, /поступлений не нашёл.*не подтверждает нулевые значения/);
  assert.match(run('income.compare', 'cur', empty).text, /^Сравнение недоступно/);
  assert.equal(run('income.ops', 'prev', empty).rows, undefined);
});

test('стартовые вопросы — три, по данным и режиму; «Все вопросы» содержит «Мои доходы»', () => {
  assert.deepEqual(starters(biz()).map((x) => x.label), ['Сколько поступило за месяц?', 'На что больше всего потратили?', 'Хватит ли денег на зарплату?']);
  const a = personaById('aigerim');
  const b2c = chatData(a, a.feed.slice(), a.balance, a.balance, NOW);
  assert.deepEqual(starters(b2c).map((x) => x.id), ['income', 'spend', 'safe']);
  assert.ok(allQuestions(biz()).some((x) => x.label === 'Мои доходы' && x.id === 'income'));
  // подписи на казахском, а действия те же
  assert.deepEqual(starters(biz(), 'kk').map((x) => x.id), ['income', 'spend', 'payroll']);
});

test('неподдерживаемое — ближайшие действия текущего режима', () => {
  const d = biz();
  assert.equal(interpret('расскажи анекдот', { period: 'cur' }, d).kind, 'none');
  const f = fallback(d);
  assert.match(f.text, /бизнеса/);
  assert.equal(f.follow.length, 3);
});

test('режим b2c: доходы считаются по карте Айгерим, «сколько можно тратить» остаётся отдельным сценарием', () => {
  const a = personaById('aigerim');
  const d = chatData(a, a.feed.slice(), a.balance, a.balance, NOW);
  const r = runIntent(interpret('мои доходы', { period: 'cur' }, d), d);
  assert.match(r.answer.text, /на ваши счета поступило 936 200 ₸/);
  const safe = interpret('Сколько я могу тратить?', { period: 'cur' }, d);
  assert.equal(safe.kind === 'run' && safe.id, 'safe');
});

test('быстрые сервисы: плитки на старте и фразы ведут в свои сценарии', async () => {
  const { serviceTiles } = await import('../concierge/core/chat-flow');
  const d = biz();
  assert.deepEqual(serviceTiles(d).map((t) => t.id), ['tickets', 'mall', 'ops', 'loan']);
  const cases: [string, string][] = [
    ['забронируй билет', 'tickets'],
    ['билет на поезд до Астаны', 'ticket.rail'],
    ['нужен авиабилет', 'ticket.air'],
    ['хочу заказать в BCC Mall', 'mall'],
    ['купить наушники', 'mall'],
    ['мои транзакции', 'ops'],
    ['погасить кредит', 'loan'],
    ['внести платёж по кредиту', 'loan.pay'],
    ['закрыть кредит досрочно полностью', 'loan.full']
  ];
  cases.forEach(([phrase, id]) => {
    const i = interpret(phrase, { period: 'cur' }, d);
    assert.equal(i.kind === 'run' && i.id, id, phrase);
  });
  // «Купил билеты…» — это AI-момент поездки, не бронь; «поездке» — не поезд
  assert.equal(interpret('Купил билеты Air Astana в Стамбул', { period: 'cur' }, d).kind, 'none');
  assert.equal(interpret('Подбери пакет к поездке в Стамбул', { period: 'cur' }, d).kind, 'none');
  // «Рассчитай кредит наличными» остаётся калькулятору
  assert.equal(interpret('Рассчитай кредит наличными', { period: 'cur' }, d).kind, 'none');
});

test('билеты, BCC Mall, транзакции и кредит считаются из демоданных', async () => {
  const { loanOf, payLoan, resetLoans, dealForOption, loanDeal } = await import('../concierge/core/chat-services');
  resetLoans();
  const d = biz();
  const air = run('ticket.air', 'cur', d);
  assert.equal(air.options!.length, 3);
  assert.match(air.text, /Алматы → Астана на 6 декабря/);
  const deal = dealForOption(air.options![0]);
  assert.equal(deal.amount, 38900);
  assert.equal(deal.cta, 'Забронировать · 38 900 ₸');
  assert.equal(run('mall', 'cur', d).options!.length, 4);
  const ops = run('ops', 'cur', d);
  assert.equal(ops.rows!.length, 15);
  assert.match(ops.text, /15 операций\. Пришло 3 485 000 ₸/);
  const loan = run('loan', 'cur', d);
  assert.match(loan.text, /остаток долга 6 800 000 ₸.*платёж 410 000 ₸ — до 10 декабря/);
  assert.equal(run('loan.pay', 'cur', d).deal!.amount, 410000);
  payLoan('coffee', 410000);
  assert.equal(loanOf('coffee')!.debt, 6390000);
  assert.equal(loanDeal('coffee', true)!.amount, 6390000);
  payLoan('coffee', 6390000);
  assert.match(run('loan', 'cur', d).text, /погашен полностью/);
  resetLoans();
});
