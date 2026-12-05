// Демо-движок консьержа: детектор, два инструмента, уточнение, итог.
// Это те же шаги, что потом сделает Go (FEATURES.md G-02…G-05). Пока бэкенда нет,
// обработчики живут в мини-приложении — так показ работает без сети (G-06, режим demo).
// Все данные синтетические.

export type Mode = 'b2c' | 'b2b';
export type Source = 'operation' | 'receipt' | 'catalog' | 'account' | 'payroll' | 'calendar' | 'history';
export type Category = 'travel' | 'cashgap';

export const SOURCE_LABEL: Record<Source, string> = {
  operation: 'операция',
  receipt: 'тестовая квитанция',
  catalog: 'тестовый каталог',
  history: 'история операций',
  account: 'счёт',
  payroll: 'ведомость',
  calendar: 'план поступлений'
};

export const CATEGORY_LABEL: Record<Category, string> = {
  travel: 'Поездки',
  cashgap: 'Кассовый разрыв'
};

export interface Receipt {
  from: string;
  to: string;
  city: string;
  country: string;
  passengers: number;
  /** Время прилёта из квитанции — нужно для трансфера (S-04). */
  arrival?: string;
}

export interface PaymentEvent {
  id: string;
  mode: Mode;
  merchant: string;
  mcc: string;
  amount: number; // списание — положительное число
  currency: 'KZT';
  receipt?: Receipt;
  balanceAfter?: number;
  payroll?: { amount: number; inDays: number };
  expectedIncome?: number;
}

export interface Prefs {
  hintsOn: boolean;
  categoriesOff: Category[];
  hidden: string[];
  /** Согласие на подсказки (M-10). Без него консьерж молчит. */
  consent: boolean;
  /** Лимит карточек в неделю (M-10, гипотеза пилота). 0 — без лимита. */
  weeklyLimit: number;
  /** Сколько карточек уже показали за 7 дней. */
  shownThisWeek: number;
}

export interface Fact {
  label: string;
  value: string;
  source: Source;
  ok: boolean;
}

export type Decision =
  | { kind: 'show'; category: Category; key: string; reason: string; facts: Fact[] }
  | { kind: 'skip'; category: Category | null; key: string; reason: string; facts: Fact[] };

export interface Service {
  id: string;
  title: string;
  price: number;
  note: string;
  /** Опция: в пакет не входит, клиент добавляет сам (S-04). */
  optional?: boolean;
}

export interface Forecast {
  balance: number;
  expected: number;
  payroll: number;
  after: number;
  deficit: number;
}

// ── форматирование ────────────────────────────────────────────────

const NBSP = ' ';
const digits = (n: number) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

/** 9 990 ₸ */
export function plain(n: number): string {
  return digits(n) + NBSP + '₸';
}

/** +190 000 ₸ / −410 000 ₸ */
export function signed(n: number): string {
  return (n < 0 ? '−' : n > 0 ? '+' : '') + plain(n);
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function dayMonth(d: Date): string {
  return d.getDate() + ' ' + MONTHS[d.getMonth()];
}

export function addDays(d: Date, days: number): Date {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + days);
  return x;
}

// ── инструменты (G-03) ────────────────────────────────────────────

const AIRLINE_MCC = /^(3[0-2]\d\d|33[0-4]\d|3350|4511)$/; // авиакомпании 3000–3350 и 4511

const TRIP_CATALOG: Record<string, { insurancePerPerson: number; esim: number; transfer: number; countryName: string; airport: string }> = {
  TR: { insurancePerPerson: 2500, esim: 4990, transfer: 12000, countryName: 'Турция', airport: 'IST' },
  AE: { insurancePerPerson: 3000, esim: 5990, transfer: 15000, countryName: 'ОАЭ', airport: 'DXB' }
};

/** Каталог поездки: услуги, цены и валюта из тестового каталога. Неизвестная страна — пусто. */
export function tripCatalog(country: string, passengers: number, arrival?: string): Service[] {
  const c = TRIP_CATALOG[country];
  if (!c || passengers < 1) return [];
  const who = passengers === 2 ? 'на двоих' : passengers === 1 ? 'на одного' : 'на ' + passengers;
  const list: Service[] = [
    { id: 'insurance', title: 'Страховка выезжающих ' + who, price: c.insurancePerPerson * passengers, note: plain(c.insurancePerPerson) + ' × ' + passengers },
    { id: 'esim', title: 'eSIM ' + c.countryName + ', 7 дней', price: c.esim, note: 'интернет 10 ГБ' }
  ];
  // S-04: трансфер — только если известно время прилёта, и только явным выбором клиента.
  if (arrival) list.push({ id: 'transfer', title: 'Трансфер ' + c.airport + ' → отель', price: c.transfer, note: 'встреча в ' + arrival, optional: true });
  return list;
}

/** Что входит в пакет сразу: всё, кроме опций. */
export function defaultSelection(services: Service[]): string[] {
  return services.filter((s) => !s.optional).map((s) => s.id);
}

/** Прогноз ликвидности: остаток к дате выплаты с учётом ожидаемых поступлений. */
export function liquidityForecast(balance: number, payroll: number, expected: number): Forecast {
  const after = balance + expected - payroll;
  return { balance, expected, payroll, after, deficit: after < 0 ? -after : 0 };
}

// ── детектор (G-02) ───────────────────────────────────────────────

export function detect(e: PaymentEvent, prefs: Prefs): Decision {
  const facts: Fact[] = [];

  if (e.mode === 'b2c') {
    const airline = AIRLINE_MCC.test(e.mcc);
    facts.push({ label: 'Платёж авиакомпании', value: e.merchant + ' · MCC ' + e.mcc + ' · ' + plain(e.amount), source: 'operation', ok: airline });
    if (!airline) return { kind: 'skip', category: null, key: 'none', reason: 'Платёж не связан с поездкой', facts };

    const r = e.receipt;
    facts.push({ label: 'Маршрут', value: r ? r.from + ' → ' + r.to + ', ' + r.city : 'неизвестен', source: 'receipt', ok: !!r });
    if (!r) return { kind: 'skip', category: 'travel', key: 'travel:unknown', reason: 'Нет маршрута: квитанции нет, по платежу страну не определить', facts };
    facts.push({ label: 'Пассажиры', value: String(r.passengers), source: 'receipt', ok: true });

    const key = 'travel:' + r.from + '-' + r.to;
    const services = tripCatalog(r.country, r.passengers, r.arrival);
    facts.push({ label: 'Услуги для страны', value: services.length ? services.map((s) => s.title + ' ' + plain(s.price)).join('; ') : 'нет в каталоге', source: 'catalog', ok: services.length > 0 });
    if (!services.length) return { kind: 'skip', category: 'travel', key, reason: 'Для страны нет услуг в каталоге', facts };
    return gate(prefs, 'travel', key, 'Поездка ' + r.from + ' → ' + r.to + ' на ' + r.passengers, facts);
  }

  if (e.balanceAfter === undefined || !e.payroll) {
    facts.push({ label: 'Остаток и ведомость', value: 'нет данных', source: 'account', ok: false });
    return { kind: 'skip', category: 'cashgap', key: 'cashgap:unknown', reason: 'Нет остатка или ведомости — прогноз не построить', facts };
  }
  const expected = e.expectedIncome || 0;
  const f = liquidityForecast(e.balanceAfter, e.payroll.amount, expected);
  facts.push({ label: 'Остаток после платежа', value: plain(f.balance), source: 'account', ok: true });
  facts.push({ label: 'Зарплата через ' + e.payroll.inDays + ' дн.', value: plain(f.payroll), source: 'payroll', ok: true });
  facts.push({ label: 'Поступления до выплаты', value: expected ? plain(expected) : 'не ожидаются', source: 'calendar', ok: true });
  facts.push({ label: 'Прогноз после выплаты', value: signed(f.after), source: 'calendar', ok: true });
  const key = 'cashgap:payroll+' + e.payroll.inDays;
  if (f.deficit === 0) return { kind: 'skip', category: 'cashgap', key, reason: 'Прогноз после выплаты ' + signed(f.after) + ' — денег хватает', facts };
  return gate(prefs, 'cashgap', key, 'Не хватает ' + plain(f.deficit) + ' на зарплату', facts);
}

// Право промолчать: согласие на подсказки, отключённая категория, уже скрытая карточка.
function gate(prefs: Prefs, category: Category, key: string, reason: string, facts: Fact[]): Decision {
  if (!prefs.consent) return { kind: 'skip', category, key, reason: 'Клиент не дал согласия на подсказки', facts };
  if (!prefs.hintsOn) return { kind: 'skip', category, key, reason: 'Подсказки выключены', facts };
  if (prefs.categoriesOff.indexOf(category) >= 0) return { kind: 'skip', category, key, reason: 'Категория «' + CATEGORY_LABEL[category] + '» выключена', facts };
  if (prefs.hidden.indexOf(key) >= 0) return { kind: 'skip', category, key, reason: 'Эту карточку уже скрыли', facts };
  if (prefs.weeklyLimit > 0 && prefs.shownThisWeek >= prefs.weeklyLimit) return { kind: 'skip', category, key, reason: 'Лимит ' + prefs.weeklyLimit + ' карточки в неделю исчерпан', facts };
  return { kind: 'show', category, key, reason, facts };
}

// ── уточнение (G-04, демо-правила вместо модели) ──────────────────
// Контракт тот же, что у будущего вызова модели: вход — фраза, текущий выбор и
// разрешённые ID; выход — новый выбор или вопрос. Неизвестные ID отбрасываются.

export type Refine =
  | { kind: 'apply'; selected: string[]; note: string }
  | { kind: 'clarify'; question: string };

// RU + KK + шала-казахский (I-03): «сақтандыру керек емес», «интернет қалдыр».
const SERVICE_WORDS: Record<string, RegExp> = {
  insurance: /страх|полис|сақтандыр/,
  esim: /e-?sim|есим|е-сим|интернет|связ|роуминг|сим|байланыс/,
  transfer: /трансфер|такси|встрет|машин|көлік/
};
const SHORT: Record<string, string> = { insurance: 'страховку', esim: 'eSIM', transfer: 'трансфер' };

const RE_REMOVE = /убер|убра|удал|не нуж|не над|уже есть|есть уже|без |откаж|отмен|керек емес|алып таста|бар ғой|бар уже| бар( |$)/;
const RE_ONLY = /только|тек /;
const RE_KEEP = /остав|нуж|добав|верн|хочу|возьм|қалдыр|қос|керек/;

export function refine(text: string, services: Service[], selected: string[]): Refine {
  const allowed = services.map((s) => s.id);
  const t = ' ' + text.toLowerCase().replace(/ё/g, 'е') + ' ';
  const clauses = t.split(/[,.;!]| но | а | и /).filter((c) => c.trim());
  const next: Record<string, boolean> = {};
  allowed.forEach((id) => (next[id] = selected.indexOf(id) >= 0));
  let understood = false;
  let last: 'remove' | 'keep' | null = null; // «убери страховку и eSIM» — глагол из прошлой части

  clauses.forEach((c) => {
    const mentioned = allowed.filter((id) => SERVICE_WORDS[id] && SERVICE_WORDS[id].test(c));
    if (!mentioned.length) return;
    if (RE_REMOVE.test(c) || (last === 'remove' && !RE_KEEP.test(c))) {
      mentioned.forEach((id) => (next[id] = false));
      last = 'remove';
      understood = true;
    } else if (RE_ONLY.test(c)) {
      allowed.forEach((id) => (next[id] = mentioned.indexOf(id) >= 0));
      last = 'keep';
      understood = true;
    } else if (RE_KEEP.test(c) || last === 'keep') {
      mentioned.forEach((id) => (next[id] = true));
      last = 'keep';
      understood = true;
    }
  });

  if (!understood) {
    const anyMention = allowed.some((id) => SERVICE_WORDS[id] && SERVICE_WORDS[id].test(t));
    if (!anyMention && RE_REMOVE.test(t)) {
      if (selected.length === 1) {
        next[selected[0]] = false;
        understood = true;
      } else {
        return { kind: 'clarify', question: 'Что убрать: ' + allowed.map((id) => SHORT[id] || id).join(' или ') + '?' };
      }
    }
  }
  if (!understood) return { kind: 'clarify', question: 'Не понял. Напишите, например: «Убери страховку».' };

  const after = allowed.filter((id) => next[id]);
  const removed = allowed.filter((id) => selected.indexOf(id) >= 0 && !next[id]).map((id) => SHORT[id]);
  const added = allowed.filter((id) => selected.indexOf(id) < 0 && next[id]).map((id) => SHORT[id]);
  const parts: string[] = [];
  if (removed.length) parts.push('Убрал ' + removed.join(' и '));
  if (added.length) parts.push('Добавил ' + added.join(' и '));
  return { kind: 'apply', selected: after, note: parts.length ? parts.join(', ') : 'Состав не изменился' };
}

/** Итог считает код по каталогу, а не модель. */
export function total(services: Service[], selected: string[]): number {
  return services.filter((s) => selected.indexOf(s.id) >= 0).reduce((sum, s) => sum + s.price, 0);
}
