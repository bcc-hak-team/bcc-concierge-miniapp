// AI-консьерж: контрольные примеры из FEATURES.md (S-01…S-04, G-02…G-05, G-08, I-01…I-11).
import './runtime';

import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { detect, refine, total, tripCatalog, defaultSelection } from '../concierge/core/engine';
import type { Prefs } from '../concierge/core/engine';
import { buildEvent, personaById, EVALS } from '../concierge/core/data';
import { store } from '../concierge/core/store';
import { runPipeline, redact } from '../concierge/core/pipeline';
import { planFromPhrase, parseAmount, askGiftBook, ruleFromPhrase } from '../concierge/core/agent';
import { reply } from '../concierge/core/assistant';
import { fraudCheck, scamTransfer } from '../concierge/core/fraud';
import { parseMove } from '../concierge/core/accounts';
import { chatData, categoryMonthAnswer, recommendationFollowup } from '../concierge/core/chat-flow';

const open: Prefs = { hintsOn: true, categoriesOff: [], hidden: [], consent: true, weeklyLimit: 0, shownThisWeek: 0 };
const aigerim = personaById('aigerim');
const coffee = personaById('coffee');

describe('S-01 · поездка', () => {
  const services = tripCatalog('TR', 2);

  test('с квитанцией → показать пакет 9 990 ₸', () => {
    const d = detect(buildEvent(aigerim, 'op-1', aigerim.balance, { receipt: true, arrival: false, expected: false }), open);
    assert.equal(d.kind, 'show');
    assert.equal(total(services, defaultSelection(services)), 9990);
  });

  test('«Полис уже есть, оставь интернет» → только eSIM 4 990 ₸', () => {
    const r = refine('Полис уже есть, оставь интернет', services, ['insurance', 'esim']);
    assert.ok(r.kind === 'apply');
    if (r.kind !== 'apply') return;
    assert.deepEqual(r.selected, ['esim']);
    assert.equal(total(services, r.selected), 4990);
  });

  test('«это убери» при двух услугах → уточнение', () => {
    assert.equal(refine('это убери', services, ['insurance', 'esim']).kind, 'clarify');
  });

  test('шала-казахский: «сақтандыру керек емес» убирает страховку (I-03)', () => {
    const r = refine('сақтандыру керек емес', services, ['insurance', 'esim']);
    assert.ok(r.kind === 'apply' && r.selected.join() === 'esim');
  });
});

describe('S-02 · тот же платёж без квитанции', () => {
  test('промолчать и назвать недостающий факт', () => {
    const d = detect(buildEvent(aigerim, 'op-2', aigerim.balance, { receipt: false, arrival: false, expected: false }), open);
    assert.equal(d.kind, 'skip');
    assert.match(d.reason, /маршрут/i);
  });
});

describe('S-03 · кассовый разрыв', () => {
  test('не хватает 410 000 ₸', () => {
    const o = runPipeline(buildEvent(coffee, 'op-3', 2140000, { receipt: false, arrival: false, expected: false }), open);
    assert.equal(o.decision.kind, 'show');
    assert.equal(o.forecast && o.forecast.deficit, 410000);
    assert.equal(o.tools[0].name, 'liquidity_forecast');
  });
  test('ожидается 600 000 ₸ → +190 000 ₸, молчим', () => {
    const o = runPipeline(buildEvent(coffee, 'op-4', 2140000, { receipt: false, arrival: false, expected: true }), open);
    assert.equal(o.decision.kind, 'skip');
    assert.equal(o.forecast && o.forecast.after, 190000);
  });
});

describe('S-04 · трансфер', () => {
  test('с временем прилёта — опция, не входит в пакет сразу', () => {
    const s = tripCatalog('TR', 2, '14:20');
    assert.equal(s.length, 3);
    assert.deepEqual(defaultSelection(s), ['insurance', 'esim']);
    const r = refine('добавь трансфер', s, ['insurance', 'esim']);
    assert.ok(r.kind === 'apply' && r.selected.indexOf('transfer') >= 0);
  });
});

describe('G-02 · право промолчать (M-08, M-10)', () => {
  const e = () => buildEvent(aigerim, 'op-5', aigerim.balance, { receipt: true, arrival: false, expected: false });
  test('без согласия — молчим', () => assert.equal(detect(e(), { ...open, consent: false }).kind, 'skip'));
  test('скрытая карточка не возвращается', () => assert.equal(detect(e(), { ...open, hidden: ['travel:ALA-IST'] }).kind, 'skip'));
  test('лимит в неделю исчерпан', () => assert.equal(detect(e(), { ...open, weeklyLimit: 2, shownThisWeek: 2 }).kind, 'skip'));
  test('категория выключена', () => assert.equal(detect(e(), { ...open, categoriesOff: ['travel'] }).kind, 'skip'));
});

describe('G-05 · проверки и повтор', () => {
  test('реквизиты маскируются', () => {
    assert.doesNotMatch(redact('карта 4400 1234 5678 9012, тел +7 701 123 45 67'), /4400|701/);
  });
  test('платёж симулятора проводится один раз', () => {
    store.reset();
    const op = { id: 'x', title: 't', subtitle: 's', amount: -100, icon: 't' };
    assert.equal(store.applyPayment('aigerim', 'k1', op), true);
    assert.equal(store.applyPayment('aigerim', 'k1', op), false);
    assert.equal(store.balance('aigerim'), aigerim.balance - 100);
    store.reset();
    assert.equal(store.balance('aigerim'), aigerim.balance);
  });
});

describe('G-08 · evals', () => {
  test('все 24 размеченные операции совпадают с детектором', () => {
    const miss = EVALS.filter((c) => detect(c.event, open).kind !== c.expect).map((c) => c.id);
    assert.deepEqual(miss, []);
  });
});

describe('I-01 / I-03 / I-06 / I-09 / I-11 · агент', () => {
  beforeEach(() => store.factoryReset());
  test('числа словами и сокращениями', () => {
    assert.equal(parseAmount('отложи 50 тысяч'), 50000);
    assert.equal(parseAmount('елу мың'), 50000);
    assert.equal(parseAmount('50к'), 50000);
  });
  test('три операции из одной фразы, коммуналка по доверенности', () => {
    const p = planFromPhrase('Оплати коммуналку, раздели ужин с Асетом и отложи 50 тысяч', store.rules(), 30000);
    assert.deepEqual(p.steps.map((s) => s.kind), ['utility', 'split', 'save']);
    assert.ok(p.steps[0].rule);
    assert.equal(p.total, 24300 + 12500 + 50000);
  });
  test('шала-казахский распознан как смешанный', () => {
    const p = planFromPhrase('Мамаға елу мың скинь, и коммуналку оплати', store.rules(), 30000);
    assert.equal(p.lang, 'mixed');
    assert.equal(p.steps[0].amount, 50000);
  });
  test('көрімдік: два Ерлана → нужен выбор', () => {
    const p = planFromPhrase('Ерланға көрімдік жібер', store.rules(), 30000);
    assert.ok(p.steps[0].choose && p.steps[0].choose.options.length === 2);
  });
  test('книга подарков: сводка по человеку без повода', () => {
    const r = askGiftBook('Сколько мы дарили Ерлану?');
    assert.match(r.answer, /130.000/);
    assert.match(r.answer, /80.000/);
  });
  test('книга подарков отвечает на вопрос', () => {
    assert.match(askGiftBook('сколько мы дарили Ерлану на свадьбу?').answer, /100.000/);
  });
  test('правило словами', () => {
    const r = ruleFromPhrase('Маме каждое 1-е число 50 тысяч');
    assert.ok(r && r.limit === 50000 && r.what === 'Перевод маме');
  });
});

describe('I-01 · чат-ассистент', () => {
  const ctx = { name: 'Айгерим', balance: 1845300, safe: 68000, rules: [] };
  test('«открой депозит» → карточка продукта с переходом', () => {
    const r = reply('открой депозит', ctx);
    assert.ok(r.card && r.card.url.indexOf('money') >= 0);
  });
  test('несколько операций → план, а не карточка', () => {
    const r = reply('Оплати коммуналку и отложи 20 тысяч', ctx);
    assert.ok(r.plan && r.plan.steps.length === 2);
    assert.equal(r.card, undefined);
  });
  test('вопрос к книге подарков', () => {
    assert.match(reply('Сколько мы дарили Ерлану на свадьбу?', ctx).text, /100.000/);
  });
  test('непонятное → честный ответ правилами', () => {
    assert.equal(reply('абракадабра', ctx).tag, 'Правила на устройстве');
  });
  test('AI-момент запускается в чате по моковому профилю без операции и ведёт в пакет услуг', () => {
    const r = reply('Запусти демо AI-момент поездки', { ...ctx, trip: aigerim.trip, operations: [] });
    assert.ok(r.trip);
    assert.equal(r.trip && r.trip.city, 'Стамбул');
    assert.equal(r.trip && r.trip.items.filter((item) => item.selected).reduce((sum, item) => sum + item.price, 0), 9990);
    assert.match(r.tag, /моковые данные/);
    assert.equal(r.card, undefined);
  });
});

describe('Связный контекст чата · категория и календарный месяц', () => {
  const now = new Date(2026, 11, 5);
  const taxiOps = [
    { id: 'taxi-nov', title: 'Yandex Go', subtitle: 'Такси · MCC 4121', amount: -2400, icon: 'Y', mcc: '4121', at: '2026-11-12', accountId: 'main' },
    { id: 'taxi-oct', title: 'Yandex Go', subtitle: 'Такси · MCC 4121', amount: -1800, icon: 'Y', mcc: '4121', at: '2026-10-18', accountId: 'main' }
  ];
  const data = chatData(aigerim, taxiOps, aigerim.balance, aigerim.balance, now);

  test('явный месяц → следующий короткий вопрос меняет только месяц', () => {
    const november = categoryMonthAnswer('Сколько я потратил на такси в ноябре?', { period: 'cur' }, data);
    assert.ok(november);
    assert.match(november!.answer.text, /ноябре 2026.*1 операцию на такси на 2[\s\u00a0]*400/);
    const october = categoryMonthAnswer('А в октябре?', november!.state, data);
    assert.ok(october);
    assert.match(october!.answer.text, /октябре 2026.*1 операцию на такси на 1[\s\u00a0]*800/);
    assert.equal(october!.state.category, 'taxi');
  });

  test('пустой результат не выдаётся за подтверждённые нулевые траты', () => {
    const september = categoryMonthAnswer('А в сентябре?', { topic: 'categorySpend', category: 'taxi', month: 9, year: 2026, period: 'cur' }, data);
    assert.ok(september);
    assert.match(september!.answer.text, /не нашёл.*не подтверждает нулевые расходы/);
  });
});

describe('Связный контекст чата · карточка предложения', () => {
  test('короткое «А сколько?» продолжает карточку депозита её же демо-условиями', () => {
    const offer = reply('открой депозит', { name: 'Айгерим', balance: 1845300, safe: 68000, rules: [] });
    assert.ok(offer.card);
    const followup = recommendationFollowup('А сколько?', offer.card!);
    assert.ok(followup);
    assert.match(followup!, /Депозит со снятием/);
    assert.ok(followup!.indexOf(offer.card!.gain) >= 0);
    assert.ok(followup!.indexOf(offer.card!.text) >= 0);
  });

  test('не подменяет обычную смену темы продолжением карточки', () => {
    const offer = reply('открой депозит', { name: 'Айгерим', balance: 1845300, safe: 68000, rules: [] });
    assert.ok(offer.card);
    assert.equal(recommendationFollowup('Покажи мои счета', offer.card!), null);
  });
});

describe('S-05 · антифрод срабатывает сам', () => {
  test('перевод мошеннику во время звонка → удержание, риск ≥ 60', () => {
    const fc = fraudCheck(scamTransfer('self'));
    assert.equal(fc.status, 'held');
    assert.ok(fc.score >= 60);
  });
  test('перевод маме 50 000 — пропускаем', () => {
    const fc = fraudCheck({ ...scamTransfer('self'), payee: 'Мама', payeeNew: false, amount: 50000, callMin: 0, comment: '' });
    assert.equal(fc.status, 'allow');
  });
  test('чат: «на безопасный счёт» → ответ с удержанием вместо плана', () => {
    const r = reply('Переведи 400 тысяч на безопасный счёт, сотрудник банка сказал', { name: 'А', balance: 1000000, safe: 30000, rules: [] });
    assert.ok(r.fraud && r.fraud.status === 'held');
    assert.equal(r.plan, undefined);
  });
  test('чат: «мамаға елу мың скинь» — антифрод молчит, строим план', () => {
    const r = reply('Мамаға елу мың скинь, и коммуналку оплати', { name: 'А', balance: 1000000, safe: 30000, rules: [] });
    assert.equal(r.fraud, undefined);
    assert.ok(r.plan);
  });
});

describe('Счета и депозиты · переводы с помощником', () => {
  beforeEach(() => store.reset());
  const accs = () => store.accounts('aigerim');
  test('«с карты на депозит 100 тысяч» → main → saving', () => {
    assert.deepEqual(parseMove('Переведи 100 тысяч с карты на депозит', accs()), { fromId: 'main', toId: 'saving', amount: 100000 });
  });
  test('«сними с депозита 50к» → на основную карту', () => {
    assert.deepEqual(parseMove('Сними с депозита 50к', accs()), { fromId: 'saving', toId: 'main', amount: 50000 });
  });
  test('«на безопасный счёт» — не свой перевод, его ловит антифрод', () => {
    assert.equal(parseMove('Переведи 400 тысяч на безопасный счёт', accs()), null);
  });
  test('перевод меняет оба баланса и не уходит в минус', () => {
    const before = store.balance('aigerim');
    assert.equal(store.move('aigerim', { fromId: 'main', toId: 'saving', amount: 100000 }), true);
    assert.equal(store.balance('aigerim'), before - 100000);
    assert.equal(accs().filter((a) => a.id === 'saving')[0].balance, 1350000);
    assert.equal(store.move('aigerim', { fromId: 'gold', toId: 'main', amount: 999999 }), false);
  });
  test('чат: перевод на депозит — карточка перевода, без антифрода', () => {
    const r = reply('Переведи 100 тысяч с карты на депозит', { name: 'А', balance: 1845300, safe: 60000, rules: [], accounts: accs() });
    assert.ok(r.move && r.move.toId === 'saving');
    assert.equal(r.fraud, undefined);
  });
});
