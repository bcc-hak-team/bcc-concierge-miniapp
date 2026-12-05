// Локальные сценарии чата: быстрые вопросы со стабильными id, разбор свободных
// фраз, контекст последней темы и ответы по демоданным выбранного профиля.
// Модель и бэкенд не нужны: всё считается на устройстве.

import type { Mode } from './engine';
import type { FeedOp, Persona } from './data';
import type { Lang } from './i18n';
import { plain, dayMonth, addDays } from './engine';
import { ticketOptions, mallOptions, loanOf, loanDeal, nextPaymentDate } from './chat-services';
import type { Deal, ServiceOption } from './chat-services';

export type Period = 'cur' | 'prev';
export type ActionId =
  | 'income'
  | 'income.ops'
  | 'income.compare'
  | 'spend'
  | 'spend.ops'
  | 'spend.compare'
  | 'payroll'
  | 'balance'
  | 'accounts'
  | 'safe'
  | 'report'
  | 'profit'
  | 'ops'
  | 'tickets'
  | 'ticket.air'
  | 'ticket.rail'
  | 'mall'
  | 'loan'
  | 'loan.pay'
  | 'loan.full'
  | 'deposit'
  | 'deposit.3'
  | 'deposit.6'
  | 'deposit.12'
  /** Ответ-подсказка: подпись уходит в чат как сообщение клиента. */
  | 'say';

export interface QuickRef {
  /** Стабильный id: обработчик вызывается по нему, текст — только подпись. */
  id: ActionId;
  label: string;
  period?: Period;
}

export interface DatedOp extends FeedOp {
  /** Дней назад от сегодня: 0 — сегодня. */
  ago: number;
}

export interface ChatData {
  mode: Mode;
  personaId: string;
  balance: number;
  totalBalance: number;
  ops: DatedOp[];
  payroll?: { amount: number; inDays: number };
  expected?: number;
  now: Date;
}

export interface OpRow {
  key: string;
  title: string;
  sub: string;
  amount: string;
  plus: boolean;
}

export interface ReportCategory {
  id: string;
  icon: string;
  name: string;
  amount: string;
  share: string;
  width: number;
  tone: string;
}

export interface ReportVM {
  title: string;
  heading: string;
  period: string;
  spend: string;
  income: string;
  change: string;
  categories: ReportCategory[];
  insight: string;
  detail: string;
}

export interface Answer {
  text: string;
  rows?: OpRow[];
  report?: ReportVM;
  accounts?: boolean;
  /** Варианты на выбор: рейсы, поезда, товары. */
  options?: ServiceOption[];
  /** Операция к подтверждению: бронь, заказ, платёж по кредиту. */
  deal?: Deal;
  follow: QuickRef[];
  /** Действие, к которому относится ответ: «а за прошлый месяц?» повторит его. */
  last?: ActionId;
  period: Period;
  /** Подпись под ответом: источник или контекст. */
  tag?: string;
}

export interface ChatState {
  last?: ActionId;
  period: Period;
  recommendationId?: number;
  topic?: string;
  category?: string;
  month?: number;
  year?: number;
}

/** Короткий уточняющий вопрос отвечает только по карточке, которую помощник только что объяснил. */
export function recommendationFollowup(text: string, card: { title: string; text: string; gain: string }): string | null {
  const t = normalize(text);
  if (!/^(а )?(сколько|какой доход|сколько принес|что верн|какой процент|какие условия)/.test(t)) return null;
  return 'По карточке «' + card.title + '»: ' + card.gain + '. Учтённый ориентир — ' + card.text + ' Это демо-оценка; перед оформлением проверьте условия на экране продукта.';
}

const MONTHS: Record<string, number> = {
  январ: 0, феврал: 1, март: 2, апрел: 3, ма: 4, июн: 5,
  июл: 6, август: 7, сентябр: 8, октябр: 9, ноябр: 10, декабр: 11
};

function monthIn(text: string): number | undefined {
  const word = normalize(text).split(' ').filter((x) => x.length >= 3).filter((x) => Object.keys(MONTHS).some((m) => x.indexOf(m) === 0))[0];
  if (!word) return undefined;
  const key = Object.keys(MONTHS).filter((m) => word.indexOf(m) === 0)[0];
  return key ? MONTHS[key] : undefined;
}

/** Точные месяцы поддерживаются только для датированных операций демо-ленты. */
export function categoryMonthAnswer(text: string, state: ChatState, d: ChatData): { answer: Answer; state: ChatState } | null {
  const t = normalize(text);
  const taxiAsked = /такси|яндекс го|yandex go|mcc 4121/.test(t);
  const month = monthIn(t);
  const followMonth = month !== undefined && /^(а |а в |а за |и в |в )/.test(t);
  const contextualMonth = followMonth && state.topic === 'categorySpend' && !!state.category;
  if (!(taxiAsked && (month !== undefined || state.month !== undefined) || contextualMonth)) return null;

  const category = taxiAsked ? 'taxi' : state.category || '';
  if (!category) return null;
  const resolvedMonth = month === undefined ? state.month : month;
  if (resolvedMonth === undefined) return null;
  const yearMatch = t.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : month === undefined && state.year ? state.year : resolvedMonth > d.now.getMonth() ? d.now.getFullYear() - 1 : d.now.getFullYear();
  const matches = d.ops.filter((op) => {
    if (op.amount >= 0) return false;
    const date = new Date(d.now.getFullYear(), d.now.getMonth(), d.now.getDate() - op.ago);
    if (date.getFullYear() !== year || date.getMonth() !== resolvedMonth) return false;
    const hay = normalize(op.title + ' ' + op.subtitle + ' ' + (op.mcc || ''));
    return category === 'taxi' && (/такси|яндекс го|yandex go/.test(hay) || op.mcc === '4121');
  });
  const total = matches.reduce((n, op) => n + Math.abs(op.amount), 0);
  const monthName = Object.keys(MONTHS).filter((m) => MONTHS[m] === resolvedMonth)[0];
  const prettyMonth: Record<string, string> = { январ: 'январе', феврал: 'феврале', март: 'марте', апрел: 'апреле', ма: 'мае', июн: 'июне', июл: 'июле', август: 'августе', сентябр: 'сентябре', октябр: 'октябре', ноябр: 'ноябре', декабр: 'декабре' };
  const label = prettyMonth[monthName] + ' ' + year;
  const answer: Answer = matches.length
    ? { text: 'В доступной демо-ленте в ' + label + ' нашёл ' + matches.length + ' ' + plural(matches.length, 'операцию', 'операции', 'операций') + ' на такси на ' + plain(total) + '. Лента может быть неполной.', follow: [], period: 'cur' }
    : { text: 'В доступной демо-ленте в ' + label + ' операций на такси не нашёл. Это не подтверждает нулевые расходы: лента может быть неполной.', follow: [], period: 'cur' };
  return { answer, state: { ...state, topic: 'categorySpend', category, month: resolvedMonth, year } };
}

export type Intent =
  | { kind: 'run'; id: ActionId; period: Period }
  | { kind: 'clarify'; answer: Answer }
  | { kind: 'none' };

const WINDOW = 30;

// ── демоданные: история операций по дням назад ──────────────────────

interface HistOp {
  title: string;
  subtitle: string;
  amount: number;
  icon: string;
  ago: number;
}

const h = (title: string, subtitle: string, amount: number, icon: string, ago: number): HistOp => ({ title, subtitle, amount, icon, ago });

/** Операции профиля за два 30-дневных окна сверх стартовой ленты. Всё выдумано. */
export const DEMO_HISTORY: Record<string, HistOp[]> = {
  coffee: [
    h('Эквайринг POS', 'Поступления за день', 540000, 'P', 4),
    h('Аренда помещения', 'ТРЦ Dostyk Plaza', -450000, 'А', 5),
    h('Kaspi QR → счёт', 'Поступления', 186000, 'Q', 6),
    h('Эквайринг POS', 'Поступления за день', 498000, 'P', 9),
    h('Food Master', 'Молоко · MCC 5451', -176000, 'F', 11),
    h('ТОО «Astana Hub»', 'Корпоративный заказ', 350000, 'A', 12),
    h('Налоги КГД', 'ИПН и соцплатежи', -96000, 'Н', 14),
    h('Coffee Roasters KZ', 'Зерно · MCC 5499', -620000, 'C', 15),
    h('Эквайринг POS', 'Поступления за день', 575000, 'P', 16),
    h('Kaspi QR → счёт', 'Поступления', 204000, 'Q', 18),
    h('Эквайринг POS', 'Поступления за день', 520000, 'P', 23),
    h('Зарплата сотрудникам', 'Ведомость · 9 человек', -1600000, 'З', 25),
    // предыдущие 30 дней
    h('Эквайринг POS', 'Поступления за день', 560000, 'P', 33),
    h('Coffee Roasters KZ', 'Зерно · MCC 5499', -600000, 'C', 35),
    h('Аренда помещения', 'ТРЦ Dostyk Plaza', -450000, 'А', 35),
    h('Kaspi QR → счёт', 'Поступления', 172000, 'Q', 36),
    h('Food Master', 'Молоко · MCC 5451', -170000, 'F', 38),
    h('Эквайринг POS', 'Поступления за день', 505000, 'P', 40),
    h('Налоги КГД', 'ИПН и соцплатежи', -92000, 'Н', 44),
    h('Эквайринг POS', 'Поступления за день', 590000, 'P', 47),
    h('Coffee Roasters KZ', 'Зерно · MCC 5499', -610000, 'C', 48),
    h('Kaspi QR → счёт', 'Поступления', 190000, 'Q', 50),
    h('Эквайринг POS', 'Поступления за день', 530000, 'P', 54),
    h('Зарплата сотрудникам', 'Ведомость · 9 человек', -1600000, 'З', 55)
  ],
  flowers: [
    h('Аренда склада', 'Nomad Goods', -410000, 'С', 4),
    h('Kaspi QR → счёт', 'Поступления', 168000, 'Q', 5),
    h('Wildberries', 'Выплата за продажи', 305000, 'W', 8),
    h('Kaspi QR → счёт', 'Поступления', 190000, 'Q', 13),
    h('Поставка товара', 'Заказ поставщику', -240000, 'П', 15),
    h('Kaspi QR → счёт', 'Поступления', 176000, 'Q', 21),
    h('Wildberries', 'Выплата за продажи', 290000, 'W', 22),
    h('Зарплата сотрудникам', 'Ведомость · 4 человека', -540000, 'З', 27),
    // предыдущие 30 дней
    h('Поставка товара', 'Заказ поставщику', -250000, 'П', 33),
    h('Kaspi QR → счёт', 'Поступления', 201000, 'Q', 34),
    h('Аренда склада', 'Nomad Goods', -410000, 'С', 34),
    h('Wildberries', 'Выплата за продажи', 276000, 'W', 38),
    h('Комиссия маркетплейса', 'Продажи и логистика', -46000, 'М', 40),
    h('Kaspi QR → счёт', 'Поступления', 158000, 'Q', 45),
    h('Поставка товара', 'Заказ поставщику', -230000, 'П', 47),
    h('Wildberries', 'Выплата за продажи', 262000, 'W', 52),
    h('Зарплата сотрудникам', 'Ведомость · 4 человека', -540000, 'З', 57)
  ],
  aigerim: [
    h('Кешбэк BCC', 'Начисление', 6200, '%', 3),
    h('Magnum', 'Супермаркет · MCC 5411', -52000, 'M', 6),
    h('Перевод от мамы', 'Входящий перевод', 40000, 'М', 7),
    h('Аренда квартиры', 'Перевод арендодателю', -220000, 'А', 12),
    h('Алсеко', 'Коммунальные услуги', -24000, 'К', 15),
    // предыдущие 30 дней
    h('Кешбэк BCC', 'Начисление', 5400, '%', 33),
    h('Magnum', 'Супермаркет · MCC 5411', -48000, 'M', 36),
    h('Glovo', 'Доставка еды · MCC 5814', -6100, 'G', 38),
    h('Зарплата', 'Зачисление', 890000, '₸', 40),
    h('Аренда квартиры', 'Перевод арендодателю', -220000, 'А', 42),
    h('Перевод от мамы', 'Входящий перевод', 30000, 'М', 45),
    h('Алсеко', 'Коммунальные услуги', -23000, 'К', 46)
  ],
  daniyar: [
    h('Зарплата', 'Зачисление', 640000, '₸', 9),
    h('Magnum', 'Супермаркет · MCC 5411', -41000, 'M', 11),
    // предыдущие 30 дней
    h('Астана ЕРЦ', 'Коммунальные услуги', -23800, 'Е', 34),
    h('Зарплата', 'Зачисление', 640000, '₸', 39),
    h('Magnum', 'Супермаркет · MCC 5411', -112000, 'M', 41),
    h('Перевод от Асет', 'Ужин', 8000, 'А', 44)
  ]
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Лента профиля с датами. Операции без даты (стартовая лента и новые демо-операции)
 * считаются последними: первая — сегодня, следующие — по дню назад.
 */
export function datedOps(personaId: string, feed: FeedOp[], now: Date): DatedOp[] {
  const today = startOfDay(now).getTime();
  const out: DatedOp[] = [];
  let undated = 0;
  feed.forEach((op) => {
    let ago = undated;
    if (op.at) {
      const t = new Date(op.at);
      if (isNaN(t.getTime())) ago = undated++;
      else ago = Math.max(0, Math.round((today - startOfDay(t).getTime()) / 86400000));
    } else undated++;
    out.push({ ...op, ago });
  });
  (DEMO_HISTORY[personaId] || []).forEach((x, i) => {
    out.push({ id: 'hist-' + personaId + '-' + i, title: x.title, subtitle: x.subtitle, amount: x.amount, icon: x.icon, ago: x.ago });
  });
  return out.sort((a, b) => a.ago - b.ago);
}

export function chatData(persona: Persona, feed: FeedOp[], balance: number, totalBalance: number, now: Date): ChatData {
  return {
    mode: persona.mode,
    personaId: persona.id,
    balance,
    totalBalance,
    ops: datedOps(persona.id, feed, now),
    payroll: persona.payroll,
    expected: persona.expected,
    now
  };
}

// ── периоды и суммы ──────────────────────────────────────────────────

function windowOf(period: Period): { from: number; to: number } {
  return period === 'cur' ? { from: 0, to: WINDOW - 1 } : { from: WINDOW, to: WINDOW * 2 - 1 };
}

function opsIn(d: ChatData, period: Period): DatedOp[] {
  const w = windowOf(period);
  return d.ops.filter((op) => op.ago >= w.from && op.ago <= w.to);
}

/** «с 6 ноября по 5 декабря» */
export function periodRange(d: ChatData, period: Period): string {
  const w = windowOf(period);
  return 'с ' + dayMonth(addDays(d.now, -w.to)) + ' по ' + dayMonth(addDays(d.now, -w.from));
}

function periodLead(d: ChatData, period: Period): string {
  return (period === 'cur' ? 'За последние 30 дней, ' : 'За предыдущие 30 дней, ') + periodRange(d, period) + ',';
}

function sum(list: DatedOp[]): number {
  return list.reduce((s, op) => s + Math.abs(op.amount), 0);
}

function bySource(list: DatedOp[]): { title: string; total: number; icon: string }[] {
  const map: Record<string, { title: string; total: number; icon: string }> = {};
  const order: string[] = [];
  list.forEach((op) => {
    if (!map[op.title]) {
      map[op.title] = { title: op.title, total: 0, icon: op.icon };
      order.push(op.title);
    }
    map[op.title].total += Math.abs(op.amount);
  });
  return order.map((k) => map[k]).sort((a, b) => b.total - a.total);
}

function rowsOf(list: DatedOp[], d: ChatData): OpRow[] {
  return list.map((op) => ({
    key: op.id,
    title: op.title,
    sub: dayMonth(addDays(d.now, -op.ago)) + ' · ' + op.subtitle,
    amount: (op.amount > 0 ? '+' : '−') + plain(Math.abs(op.amount)),
    plus: op.amount > 0
  }));
}

function ops(d: ChatData, period: Period, sign: 1 | -1): DatedOp[] {
  return opsIn(d, period).filter((op) => (sign > 0 ? op.amount > 0 : op.amount < 0));
}

function pct(a: number, b: number): number {
  return Math.round((Math.abs(a - b) / b) * 100);
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

// ── подписи вопросов ─────────────────────────────────────────────────

const QUESTION: Record<string, { ru: string; kk: string }> = {
  income: { ru: 'Сколько поступило за месяц?', kk: 'Айына қанша түсті?' },
  incomeShort: { ru: 'Мои доходы', kk: 'Менің кірістерім' },
  spendB2b: { ru: 'На что больше всего потратили?', kk: 'Ең көп неге жұмсалды?' },
  spendB2c: { ru: 'На что я больше всего трачу?', kk: 'Ең көп неге жұмсаймын?' },
  spendShort: { ru: 'Мои расходы', kk: 'Менің шығыстарым' },
  payroll: { ru: 'Хватит ли денег на зарплату?', kk: 'Жалақыға ақша жете ме?' },
  balance: { ru: 'Какой остаток на счёте?', kk: 'Шотта қанша қалды?' },
  safe: { ru: 'Сколько можно тратить в день?', kk: 'Күніне қанша жұмсауға болады?' },
  report: { ru: 'Отчёт за месяц', kk: 'Айлық есеп' },
  compare: { ru: 'Сравнить с прошлым месяцем', kk: 'Өткен аймен салыстыру' },
  accounts: { ru: 'Мои счета', kk: 'Менің шоттарым' }
};

function q(key: string, lang: Lang): string {
  const x = QUESTION[key];
  return lang === 'kk' ? x.kk : x.ru;
}

/** Три стартовых вопроса — только те, на которые в данных есть ответ. */
export function starters(d: ChatData, lang: Lang = 'ru'): QuickRef[] {
  const list: QuickRef[] = [];
  if (ops(d, 'cur', 1).length) list.push({ id: 'income', label: q('income', lang), period: 'cur' });
  if (ops(d, 'cur', -1).length) list.push({ id: 'spend', label: q(d.mode === 'b2b' ? 'spendB2b' : 'spendB2c', lang), period: 'cur' });
  if (d.mode === 'b2b' && d.payroll) list.push({ id: 'payroll', label: q('payroll', lang) });
  if (d.mode === 'b2c') list.push({ id: 'safe', label: q('safe', lang) });
  list.push({ id: 'balance', label: q('balance', lang) });
  return list.slice(0, 3);
}

/** Все локальные вопросы режима — для листа «Все вопросы». */
export function allQuestions(d: ChatData, lang: Lang = 'ru'): QuickRef[] {
  const list: QuickRef[] = [
    { id: 'income', label: q('incomeShort', lang), period: 'cur' },
    { id: 'spend', label: q('spendShort', lang), period: 'cur' },
    { id: 'income', label: q('income', lang), period: 'cur' },
    { id: 'spend', label: q(d.mode === 'b2b' ? 'spendB2b' : 'spendB2c', lang), period: 'cur' },
    { id: 'income.compare', label: q('compare', lang) }
  ];
  if (d.mode === 'b2b' && d.payroll) list.push({ id: 'payroll', label: q('payroll', lang) });
  if (d.mode === 'b2c') list.push({ id: 'safe', label: q('safe', lang) });
  list.push({ id: 'balance', label: q('balance', lang) });
  list.push({ id: 'accounts', label: q('accounts', lang) });
  list.push({ id: 'report', label: q('report', lang), period: 'cur' });
  return list;
}

// ── ответы ───────────────────────────────────────────────────────────

function flowAnswer(id: 'income' | 'spend', d: ChatData, period: Period): Answer {
  const income = id === 'income';
  const list = ops(d, period, income ? 1 : -1);
  const other: Period = period === 'cur' ? 'prev' : 'cur';
  const word = income ? 'поступлений' : 'расходов';
  if (!list.length) {
    return {
      text: 'В доступной демо-ленте («' + periodRange(d, period) + '») ' + word + ' не нашёл. Это не подтверждает нулевые значения: лента может быть неполной.',
      follow: ops(d, other, income ? 1 : -1).length ? [{ id, label: period === 'cur' ? 'За прошлый месяц' : 'За последние 30 дней', period: other }] : [],
      last: id,
      period
    };
  }
  const total = sum(list);
  const top = bySource(list);
  const where = d.mode === 'b2b' ? 'на счёт' : 'на ваши счета';
  let text = periodLead(d, period) + (income ? ' ' + where + ' поступило ' : ' списано ') + plain(total) + '.';
  if (top.length === 1) text += income ? ' Всё — от «' + top[0].title + '».' : ' Всё — «' + top[0].title + '».';
  else {
    const share = Math.round((top[0].total / total) * 100);
    text += ' Больше всего — «' + top[0].title + '» (' + plain(top[0].total) + (income ? '' : ', ' + share + '%') + ') и «' + top[1].title + '» (' + plain(top[1].total) + ').';
  }
  const follow: QuickRef[] = [{ id: income ? 'income.ops' : 'spend.ops', label: income ? 'Показать поступления' : 'Показать расходы', period }];
  if (period === 'cur') follow.push({ id: income ? 'income.compare' : 'spend.compare', label: 'Сравнить с прошлым месяцем' });
  else follow.push({ id, label: 'За последние 30 дней', period: 'cur' });
  return { text, follow, last: id, period };
}

function listAnswer(id: 'income.ops' | 'spend.ops', d: ChatData, period: Period): Answer {
  const income = id === 'income.ops';
  const list = ops(d, period, income ? 1 : -1);
  const word = income ? 'Поступлений' : 'Расходов';
  if (!list.length) {
    return { text: 'В доступной демо-ленте («' + periodRange(d, period) + '») ' + word.toLowerCase() + ' не нашёл. Это не подтверждает нулевые значения: лента может быть неполной.', follow: [], last: id, period };
  }
  const n = list.length;
  const text = (income ? 'Поступления ' : 'Расходы ') + periodRange(d, period) + ': ' + n + ' ' + plural(n, 'операция', 'операции', 'операций') + ' на ' + plain(sum(list)) + '.';
  const follow: QuickRef[] = period === 'cur'
    ? [{ id: income ? 'income.compare' : 'spend.compare', label: 'Сравнить с прошлым месяцем' }]
    : [{ id: id, label: 'За последние 30 дней', period: 'cur' }];
  follow.push(income ? { id: 'spend', label: 'А расходы?', period } : { id: 'income', label: 'А поступления?', period });
  return { text, rows: rowsOf(list, d), follow, last: id, period };
}

function compareAnswer(id: 'income.compare' | 'spend.compare', d: ChatData): Answer {
  const income = id === 'income.compare';
  const sign = income ? 1 : -1;
  const label = income ? 'Поступления' : 'Расходы';
  const cur = sum(ops(d, 'cur', sign));
  if (!opsIn(d, 'prev').length) {
    return {
      text: 'Сравнение недоступно: за предыдущие 30 дней, ' + periodRange(d, 'prev') + ', в демоданных нет операций. ' + label + ' за последние 30 дней — ' + plain(cur) + '.',
      follow: [{ id: income ? 'income.ops' : 'spend.ops', label: income ? 'Показать поступления' : 'Показать расходы', period: 'cur' }],
      last: income ? 'income' : 'spend',
      period: 'cur'
    };
  }
  const prev = sum(ops(d, 'prev', sign));
  let text = label + ' за последние 30 дней — ' + plain(cur);
  if (!prev) text += ', а за предыдущие 30 дней их не было.';
  else if (cur === prev) text += ' — столько же, сколько за предыдущие 30 дней.';
  else text += ': на ' + plain(Math.abs(cur - prev)) + ' (' + pct(cur, prev) + '%) ' + (cur > prev ? 'больше' : 'меньше') + ', чем за предыдущие 30 дней (' + plain(prev) + ').';
  return {
    text,
    follow: [
      { id: income ? 'income.ops' : 'spend.ops', label: income ? 'Показать поступления' : 'Показать расходы', period: 'cur' },
      { id: income ? 'income' : 'spend', label: 'Что было в прошлом месяце?', period: 'prev' }
    ],
    last: income ? 'income' : 'spend',
    period: 'cur'
  };
}

function payrollAnswer(d: ChatData): Answer {
  const p = d.payroll;
  if (!p) return { text: 'В демоданных этого профиля нет графика зарплаты.', follow: [{ id: 'balance', label: 'Какой остаток?' }], period: 'cur' };
  const left = d.balance - p.amount;
  const when = 'через ' + p.inDays + ' ' + plural(p.inDays, 'день', 'дня', 'дней');
  let text: string;
  if (left >= 0) {
    text = 'Да, хватает. Зарплата ' + plain(p.amount) + ' ' + when + ', на счёте ' + plain(d.balance) + ' — после выплаты останется ' + plain(left) + '.';
  } else {
    const gap = -left;
    text = 'Пока не хватает ' + plain(gap) + '. Зарплата ' + plain(p.amount) + ' ' + when + ', на счёте ' + plain(d.balance) + '.';
    if (d.expected) {
      text += d.expected >= gap
        ? ' Ожидаемое поступление ' + plain(d.expected) + ' закроет разрыв.'
        : ' Даже с ожидаемым поступлением ' + plain(d.expected) + ' не хватит ' + plain(gap - d.expected) + '.';
    }
  }
  return {
    text,
    follow: [
      { id: 'income', label: 'Сколько поступило за месяц?', period: 'cur' },
      { id: 'report', label: 'Отчёт за месяц', period: 'cur' }
    ],
    last: 'payroll',
    period: 'cur'
  };
}

function balanceAnswer(d: ChatData): Answer {
  const where = d.mode === 'b2b' ? 'На бизнес-счёте' : 'На карте';
  let text = where + ' сейчас ' + plain(d.balance) + '.';
  if (d.totalBalance !== d.balance) text += ' Всего на всех счетах — ' + plain(d.totalBalance) + '.';
  return {
    text,
    follow: [
      { id: 'accounts', label: 'Мои счета' },
      { id: 'income', label: 'Сколько поступило за месяц?', period: 'cur' }
    ],
    last: 'balance',
    period: 'cur'
  };
}

function daysLeftInMonth(now: Date): number {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.max(1, last - now.getDate() + 1);
}

function safeAnswer(d: ChatData): Answer {
  const days = daysLeftInMonth(d.now);
  const safe = Math.floor(d.balance / days / 100) * 100;
  return {
    text: 'Сегодня можно тратить ' + plain(safe) + ' в день: на карте ' + plain(d.balance) + ', до конца месяца ' + days + ' ' + plural(days, 'день', 'дня', 'дней') + '.',
    follow: [
      { id: 'spend', label: 'На что я больше всего трачу?', period: 'cur' },
      { id: 'income', label: 'Сколько поступило за месяц?', period: 'cur' }
    ],
    last: 'safe',
    period: 'cur'
  };
}

const TONES = ['blue', 'green', 'yellow', 'coral', 'purple'];

function reportAnswer(d: ChatData, period: Period): Answer {
  const spendList = ops(d, period, -1);
  const incomeList = ops(d, period, 1);
  const spend = sum(spendList);
  const income = sum(incomeList);
  const top = bySource(spendList).slice(0, 5);
  const categories = top.map((c, i) => {
    const share = spend ? Math.round((c.total / spend) * 100) : 0;
    return { id: 'c' + i, icon: c.icon, name: c.title, amount: plain(c.total), share: share + '%', width: Math.max(4, share), tone: TONES[i % TONES.length] };
  });
  const prevSpend = sum(ops(d, period === 'cur' ? 'prev' : 'cur', -1));
  const comparable = period === 'cur' && opsIn(d, 'prev').length > 0 && prevSpend > 0;
  const change = comparable ? (spend >= prevSpend ? '+' : '−') + pct(spend, prevSpend) + '%' : '—';
  const net = income - spend;
  const report: ReportVM = {
    title: d.mode === 'b2b' ? 'AI-CFO' : 'Финансовый отчёт',
    heading: period === 'cur' ? 'Отчёт за последние 30 дней' : 'Отчёт за предыдущие 30 дней',
    period: periodRange(d, period),
    spend: plain(spend),
    income: plain(income),
    change,
    categories,
    insight: top.length ? 'Больше всего ушло на «' + top[0].title + '» — ' + categories[0].share + ' расходов.' : 'Расходов за период нет.',
    detail: comparable
      ? 'Расходы ' + (spend >= prevSpend ? 'выросли' : 'снизились') + ' на ' + pct(spend, prevSpend) + '% к предыдущим 30 дням (' + plain(prevSpend) + ').'
      : 'Сравнение с прошлым периодом недоступно.'
  };
  return {
    text: 'Поступления ' + plain(income) + ', расходы ' + plain(spend) + ' — ' + (net >= 0 ? 'денег пришло больше, чем ушло, на ' + plain(net) : 'ушло больше, чем пришло, на ' + plain(-net)) + '. Это движение по счёту, не прибыль.',
    report,
    follow: [
      { id: 'income.ops', label: 'Показать поступления', period },
      { id: 'spend.ops', label: 'Показать расходы', period }
    ],
    last: 'report',
    period
  };
}

function profitAnswer(): Answer {
  return {
    text: 'Прибыль не считаю: в демоданных есть только движение денег по счёту, без себестоимости и начислений. Поступления — это ещё не прибыль.',
    follow: [
      { id: 'income', label: 'Сколько поступило за месяц?', period: 'cur' },
      { id: 'report', label: 'Отчёт за месяц', period: 'cur' }
    ],
    period: 'cur'
  };
}

export interface ServiceTile {
  id: ActionId;
  icon: string;
  label: string;
  sub: string;
  tone: string;
}

/** Плитки быстрых сервисов на стартовом экране чата. */
export function serviceTiles(d: ChatData, lang: Lang = 'ru'): ServiceTile[] {
  const kk = lang === 'kk';
  const loan = loanOf(d.personaId);
  return [
    { id: 'tickets', icon: 'airplaneup', label: kk ? 'Билеттер' : 'Билеты', sub: kk ? 'Авиа және ТЖ' : 'Авиа и ЖД', tone: 'sky' },
    { id: 'mall', icon: 'shop', label: 'BCC Mall', sub: kk ? 'Тапсырыс беру' : 'Сделать заказ', tone: 'purple' },
    { id: 'ops', icon: 'history', label: kk ? 'Транзакциялар' : 'Мои транзакции', sub: kk ? '30 күн' : 'За 30 дней', tone: 'emerald' },
    { id: 'loan', icon: 'calculator', label: kk ? 'Несиені өтеу' : 'Погасить кредит', sub: loan && loan.debt ? plain(loan.payment) + (kk ? ' төлем' : ' платёж') : kk ? 'Несие жоқ' : 'Кредитов нет', tone: 'honey' }
  ];
}

function opsAnswer(d: ChatData): Answer {
  const list = opsIn(d, 'cur');
  if (!list.length) return { text: 'За последние 30 дней операций нет.', follow: [], last: 'ops', period: 'cur' };
  const inc = sum(list.filter((op) => op.amount > 0));
  const out = sum(list.filter((op) => op.amount < 0));
  return {
    text: 'Операции ' + periodRange(d, 'cur') + ': ' + list.length + ' ' + plural(list.length, 'операция', 'операции', 'операций') + '. Пришло ' + plain(inc) + ', ушло ' + plain(out) + '.',
    rows: rowsOf(list, d),
    follow: [
      { id: 'income', label: 'Сколько поступило?', period: 'cur' },
      { id: 'spend', label: 'На что потратили?', period: 'cur' }
    ],
    last: 'ops',
    period: 'cur'
  };
}

function ticketsAnswer(kind: 'air' | 'rail' | '', d: ChatData): Answer {
  if (!kind) {
    return {
      text: 'Забронирую билет прямо здесь. Чем удобнее добраться?',
      follow: [
        { id: 'ticket.air', label: 'Авиабилеты' },
        { id: 'ticket.rail', label: 'ЖД билеты' }
      ],
      period: 'cur'
    };
  }
  const options = ticketOptions(kind, d.now);
  return {
    text: (kind === 'air' ? 'Рейсы' : 'Поезда') + ' Алматы → Астана на ' + dayMonth(addDays(d.now, 1)) + '. Выберите вариант — бронь подтвердите на следующем шаге.',
    options,
    follow: [kind === 'air' ? { id: 'ticket.rail', label: 'Лучше поездом' } : { id: 'ticket.air', label: 'Лучше самолётом' }],
    period: 'cur'
  };
}

function mallAnswer(): Answer {
  return {
    text: 'Популярное в BCC Mall. Выберите товар — заказ оформлю здесь, оплату подтвердите.',
    options: mallOptions(),
    follow: [],
    period: 'cur'
  };
}

function loanAnswer(id: 'loan' | 'loan.pay' | 'loan.full', d: ChatData): Answer {
  const l = loanOf(d.personaId);
  if (!l || !l.debt) {
    return { text: l ? 'Кредит «' + l.name + '» погашен полностью — долга нет.' : 'Активных кредитов нет.', follow: [{ id: 'ops', label: 'Мои транзакции' }], period: 'cur' };
  }
  if (id === 'loan') {
    const date = nextPaymentDate(l.day, d.now);
    return {
      text: '«' + l.name + '»: остаток долга ' + plain(l.debt) + ', ставка ' + l.rate + '. Следующий платёж ' + plain(l.payment) + ' — до ' + dayMonth(date) + '.',
      follow: [
        { id: 'loan.pay', label: 'Внести платёж · ' + plain(l.payment) },
        { id: 'loan.full', label: 'Погасить полностью' }
      ],
      period: 'cur'
    };
  }
  const deal = loanDeal(d.personaId, id === 'loan.full');
  return {
    text: 'Проверьте платёж. Деньги спишутся с основного счёта только после подтверждения.',
    deal: deal || undefined,
    follow: [],
    period: 'cur'
  };
}

/** Обработчик быстрого действия по стабильному id. */
export function run(id: ActionId, period: Period, d: ChatData): Answer {
  switch (id) {
    case 'income':
    case 'spend':
      return flowAnswer(id, d, period);
    case 'income.ops':
    case 'spend.ops':
      return listAnswer(id, d, period);
    case 'income.compare':
    case 'spend.compare':
      return compareAnswer(id, d);
    case 'payroll':
      return d.mode === 'b2b' ? payrollAnswer(d) : safeAnswer(d);
    case 'balance':
      return balanceAnswer(d);
    case 'accounts':
      return { text: d.mode === 'b2b' ? 'Счета бизнеса:' : 'Ваши счета и карты:', accounts: true, follow: [{ id: 'income', label: 'Сколько поступило за месяц?', period: 'cur' }], last: 'accounts', period: 'cur' };
    case 'safe':
      return safeAnswer(d);
    case 'report':
      return reportAnswer(d, period);
    case 'profit':
      return profitAnswer();
    case 'ops':
      return opsAnswer(d);
    case 'tickets':
      return ticketsAnswer('', d);
    case 'ticket.air':
      return ticketsAnswer('air', d);
    case 'ticket.rail':
      return ticketsAnswer('rail', d);
    case 'mall':
      return mallAnswer();
    case 'loan':
    case 'loan.pay':
    case 'loan.full':
      return loanAnswer(id, d);
  }
  return fallback(d);
}

/** Неподдерживаемый запрос: короткий ответ и ближайшие действия текущего режима. */
export function fallback(d: ChatData, lang: Lang = 'ru'): Answer {
  return {
    text: d.mode === 'b2b'
      ? 'Я ваш персональный AI-помощник BCC и помогу с финансами бизнеса. Спросите о счетах, поступлениях, расходах или платежах. Если вопрос срочный — обратитесь в поддержку по номеру 666.'
      : 'Я ваш персональный AI-помощник BCC и помогу с вашими счетами, операциями и возможностями приложения. Напишите вопрос своими словами. Если вопрос срочный — обратитесь в поддержку по номеру 666.',
    follow: starters(d, lang),
    period: 'cur'
  };
}

// ── разбор свободной фразы ───────────────────────────────────────────

export function normalize(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:«»"'()\-–—…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lev(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const row: number[] = [];
  for (let j = 0; j <= n; j++) row.push(j);
  for (let i = 1; i <= m; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[n];
}

/** Слово начинается с основы, допускается одна опечатка для основ от 5 букв. */
// Слова периода похожи на основы («прошлый» ≈ «пришл»): для них опечатки не ищем.
const NO_FUZZY = /^(прошл|предыдущ|последн|текущ|месяц|неделю)/;

function stemHit(word: string, stem: string): boolean {
  if (word.indexOf(stem) === 0) return true;
  if (NO_FUZZY.test(word) || stem.length < 5 || word.length < stem.length - 1) return false;
  for (let k = stem.length - 1; k <= stem.length + 1; k++) {
    if (k <= word.length && lev(word.slice(0, k), stem) <= 1) return true;
  }
  return false;
}

function anyStem(words: string[], stems: string[]): boolean {
  return words.some((w) => stems.some((s) => stemHit(w, s)));
}

const INCOME = ['доход', 'поступ', 'пришл', 'пришел', 'зачисл', 'приход', 'выручк', 'кіріс', 'кирис', 'түсім', 'тусим', 'түсті'];
const SPEND = ['расход', 'траты', 'трат', 'потрат', 'тратим', 'трачу', 'списан', 'затрат', 'шығыс', 'шыгыс'];
const BALANCE = ['остат', 'баланс', 'қалдық', 'калдык'];
const LIST = ['покаж', 'список', 'операц', 'детал', 'подробн', 'выписк'];
const PROFIT = ['прибыл', 'маржа', 'марж', 'пайда'];
const REPORT = ['отчет', 'сводк', 'есеп'];
const COMPARE = ['сравн', 'динамик', 'салыстыр'];

function periodOf(t: string): Period | null {
  if (/прошл|предыдущ|в том месяце|өткен|откен/.test(t)) return 'prev';
  if (/этот месяц|этом месяце|текущ|сейчас|последн|за месяц|30 дней|осы ай/.test(t)) return 'cur';
  return null;
}

function base(id: ActionId | undefined): ActionId | undefined {
  if (id === 'income.compare') return 'income';
  if (id === 'spend.compare') return 'spend';
  return id;
}

/** Свободная фраза → действие, уточняющий вопрос или «не понял». */
export function interpret(text: string, state: ChatState, d: ChatData): Intent {
  const t = normalize(text);
  if (!t) return { kind: 'none' };
  const words = t.split(' ');
  const asked = periodOf(t);
  // Без явного периода держим период последнего ответа.
  const period: Period = asked || (state.last ? state.period : 'cur');

  // Сервисы: транзакции, билеты, BCC Mall, кредит.
  if (/транзакц|мои операци|история операц|последние операц|все операци/.test(t)) return { kind: 'run', id: 'ops', period: 'cur' };
  const rail = words.some((w) => /^(поезд|поезда|поездом|жд|ктж|вагон|купе|плацкарт)$/.test(w));
  const air = words.some((w) => /^(авиа|авиабилет|авиабилеты|самолет|самолетом|рейс|рейсы|перелет)$/.test(w));
  const ticket = rail || air || anyStem(words, ['билет', 'забронир', 'бронь', 'бронир']);
  if (ticket && !/купил|ерлан|дарил/.test(t)) return { kind: 'run', id: rail ? 'ticket.rail' : air ? 'ticket.air' : 'tickets', period: 'cur' };
  if (/bcc ?mall|бцк ?молл|молл|mall/.test(t) || /(закажи|заказать|купи|купить) (товар|телефон|айфон|iphone|наушник|пылесос|кофемашин)/.test(t)) return { kind: 'run', id: 'mall', period: 'cur' };
  if (/кредит|ипотек|займ|несие/.test(t) && /погас|оплат|внес|плат|долг|закр|досрочн|мой кредит|мои кредит|остаток|өте/.test(t)) {
    const full = /полност|досрочн|целиком|закры|весь/.test(t);
    const pay = /внес|оплат|ежемесячн/.test(t);
    return { kind: 'run', id: full ? 'loan.full' : pay ? 'loan.pay' : 'loan', period: 'cur' };
  }

  if (/можно тратить|могу тратить|могу потратить|сколько тратить в день|в день тратить/.test(t)) return { kind: 'run', id: 'safe', period: 'cur' };
  if (anyStem(words, PROFIT) || (d.mode === 'b2b' && /заработал/.test(t))) return { kind: 'run', id: 'profit', period };

  const income = anyStem(words, INCOME) || (d.mode === 'b2c' && /зарплат|заработал/.test(t));
  const spend = anyStem(words, SPEND) || /куда ушл|на что ушл|на что больше/.test(t);
  const list = anyStem(words, LIST);

  if (d.mode === 'b2b' && /зарплат|ведомост|фот\b|кассов\w* разрыв|хватит ли|хватит денег|жалақы|жалакы/.test(t)) return { kind: 'run', id: 'payroll', period: 'cur' };
  if (anyStem(words, COMPARE) || /чем в прошлом|по сравнению/.test(t)) {
    const topic = spend && !income ? 'spend' : income ? 'income' : base(state.last) === 'spend' ? 'spend' : 'income';
    return { kind: 'run', id: topic === 'spend' ? 'spend.compare' : 'income.compare', period: 'cur' };
  }
  if (anyStem(words, REPORT) || /ai cfo|aicfo/.test(t)) return { kind: 'run', id: 'report', period };

  if (income && !spend) return { kind: 'run', id: list ? 'income.ops' : 'income', period };
  if (spend && !income) return { kind: 'run', id: list ? 'spend.ops' : 'spend', period };
  if (income && spend) return { kind: 'run', id: 'report', period };
  if (anyStem(words, BALANCE) || /сколько (у меня )?денег на|на счету|на счете|на карте/.test(t)) return { kind: 'run', id: 'balance', period: 'cur' };

  // «покажи», «подробнее» — список по теме последнего ответа.
  const lastBase = base(state.last);
  if (/^(покажи|показать|подробнее|детали|список|покажи операции|покажи список)$/.test(t) && (lastBase === 'income' || lastBase === 'spend')) {
    return { kind: 'run', id: lastBase === 'income' ? 'income.ops' : 'spend.ops', period: state.period };
  }
  // «а за прошлый месяц?» — та же тема, другой период.
  if (asked && words.length <= 6 && state.last) {
    const last = base(state.last) as ActionId;
    if (last === 'income' || last === 'spend' || last === 'income.ops' || last === 'spend.ops' || last === 'report') return { kind: 'run', id: last, period: asked };
  }
  if (asked && words.length <= 6) {
    return {
      kind: 'clarify',
      answer: {
        text: 'Что показать ' + (asked === 'prev' ? 'за прошлый месяц' : 'за последние 30 дней') + '?',
        follow: [
          { id: 'income', label: 'Поступления', period: asked },
          { id: 'spend', label: 'Расходы', period: asked }
        ],
        period: asked
      }
    };
  }
  if (/денег|деньги|ақша|акша|финанс/.test(t) && words.length <= 5) {
    return {
      kind: 'clarify',
      answer: {
        text: 'Что показать: остаток или поступления?',
        follow: [
          { id: 'balance', label: 'Остаток' },
          { id: 'income', label: 'Поступления', period: 'cur' }
        ],
        period: 'cur'
      }
    };
  }
  return { kind: 'none' };
}
