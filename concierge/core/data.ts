// Синтетические данные демо: персоны (по две на режим, M-10), ленты, события
// симулятора (S-01…S-04) и размеченный набор для evals (G-08). Всё выдумано.

import type { Mode, PaymentEvent, Receipt } from './engine';

export interface FeedOp {
  id: string;
  title: string;
  subtitle: string;
  amount: number; // + зачисление, − списание
  icon: string;
  mcc?: string;
  at?: string;
  accountId?: string;
}

export interface Persona {
  id: string;
  mode: Mode;
  name: string;
  role: string;
  initials: string;
  balance: number;
  feed: FeedOp[];
  /** Данные для событий симулятора этой персоны. */
  trip?: Receipt;
  payroll?: { amount: number; inDays: number };
  expected?: number;
  rent?: { merchant: string; amount: number };
}

export const PERSONAS: Persona[] = [
  {
    id: 'aigerim',
    mode: 'b2c',
    name: 'Айгерим',
    role: 'Карта BCC · Алматы',
    initials: 'АС',
    balance: 1845300,
    trip: { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2, arrival: '14:20' },
    feed: [
      { id: 'aig-delivery-1', title: 'Glovo', subtitle: 'Доставка еды · MCC 5814', amount: -6400, icon: 'G', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-2', title: 'Wolt', subtitle: 'Доставка еды · MCC 5814', amount: -5200, icon: 'W', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-3', title: 'Glovo', subtitle: 'Доставка еды · MCC 5814', amount: -7100, icon: 'G', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-4', title: 'Wolt', subtitle: 'Доставка еды · MCC 5814', amount: -4800, icon: 'W', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-5', title: 'Glovo', subtitle: 'Доставка еды · MCC 5814', amount: -6800, icon: 'G', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-6', title: 'Wolt', subtitle: 'Доставка еды · MCC 5814', amount: -5500, icon: 'W', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-7', title: 'Glovo', subtitle: 'Доставка еды · MCC 5814', amount: -5900, icon: 'G', mcc: '5814', accountId: 'main' },
      { id: 'aig-delivery-8', title: 'Wolt', subtitle: 'Доставка еды · MCC 5814', amount: -6300, icon: 'W', mcc: '5814', accountId: 'main' },
      { id: 'c1', title: 'Starbucks Esentai', subtitle: 'Кафе · MCC 5814', amount: -2900, icon: 'S' },
      { id: 'c2', title: 'Yandex Go', subtitle: 'Такси · MCC 4121', amount: -1850, icon: 'Y' },
      { id: 'c3', title: 'Зарплата', subtitle: 'Зачисление', amount: 890000, icon: '₸' }
    ]
  },
  {
    id: 'daniyar',
    mode: 'b2c',
    name: 'Данияр',
    role: 'Семья из 4 · Астана',
    initials: 'ДК',
    balance: 1260000,
    trip: { from: 'NQZ', to: 'DXB', city: 'Дубай', country: 'AE', passengers: 1 },
    feed: [
      { id: 'd1', title: 'Magnum', subtitle: 'Супермаркет · MCC 5411', amount: -38400, icon: 'M' },
      { id: 'd2', title: 'Астана ЕРЦ', subtitle: 'Коммунальные услуги', amount: -24300, icon: 'Е' },
      { id: 'd3', title: 'Перевод от Асет', subtitle: 'Ужин в «Тюбетейке»', amount: 12500, icon: 'А' }
    ]
  },
  {
    id: 'coffee',
    mode: 'b2b',
    name: 'ИП «Coffee Point»',
    role: 'Кофейня · 3 точки',
    initials: 'CP',
    balance: 2140000,
    payroll: { amount: 1600000, inDays: 5 },
    expected: 600000,
    rent: { merchant: 'ТРЦ Dostyk Plaza', amount: 950000 },
    feed: [
      { id: 'b1', title: 'Эквайринг POS', subtitle: 'Поступления за день', amount: 612000, icon: 'P' },
      { id: 'b2', title: 'Coffee Roasters KZ', subtitle: 'Зерно · MCC 5499', amount: -640000, icon: 'C' },
      { id: 'b3', title: 'Food Master', subtitle: 'Молоко · MCC 5451', amount: -184000, icon: 'F' }
    ]
  },
  {
    id: 'flowers',
    mode: 'b2b',
    name: 'ТОО «Nomad Goods»',
    role: 'Селлер на маркетплейсах',
    initials: 'NG',
    balance: 820000,
    payroll: { amount: 540000, inDays: 3 },
    expected: 180000,
    rent: { merchant: 'Аренда склада Nomad Goods', amount: 410000 },
    feed: [
      { id: 'f1', title: 'Kaspi QR → счёт', subtitle: 'Поступления', amount: 214000, icon: 'Q' },
      { id: 'f2', title: 'Поставка товара', subtitle: 'Заказ поставщику', amount: -260000, icon: 'П' },
      { id: 'f3', title: 'Комиссия маркетплейса', subtitle: 'Продажи и логистика', amount: -48000, icon: 'М' }
    ]
  }
];

export function personasOf(mode: Mode): Persona[] {
  return PERSONAS.filter((p) => p.mode === mode);
}

export function personaById(id: string): Persona {
  return PERSONAS.filter((p) => p.id === id)[0] || PERSONAS[0];
}

/** Переключатели пульта ведущего (M-02). */
export interface SimToggles {
  receipt: boolean; // S-01 / S-02
  arrival: boolean; // S-04
  expected: boolean; // S-03, вторая ветка
  scam?: boolean; // S-05: перевод мошеннику — антифрод срабатывает сам
}

export function simTitle(p: Persona): { title: string; subtitle: string; amount: number } {
  if (p.mode === 'b2c') return { title: 'Air Astana', subtitle: 'Авиабилеты · MCC 4511', amount: p.id === 'daniyar' ? 214000 : 185000 };
  const r = p.rent || { merchant: 'Аренда', amount: 0 };
  return { title: r.merchant, subtitle: 'Аренда · декабрь', amount: r.amount };
}

/** Собирает событие для детектора (G-01). Готовый ответ не передаём — решает детектор. */
export function buildEvent(p: Persona, id: string, balanceBefore: number, t: SimToggles): PaymentEvent {
  const s = simTitle(p);
  if (p.mode === 'b2c') {
    let receipt: Receipt | undefined;
    if (t.receipt && p.trip) {
      receipt = { from: p.trip.from, to: p.trip.to, city: p.trip.city, country: p.trip.country, passengers: p.trip.passengers };
      if (t.arrival) receipt.arrival = p.trip.arrival || '14:20';
    }
    return { id, mode: 'b2c', merchant: s.title, mcc: '4511', amount: s.amount, currency: 'KZT', receipt };
  }
  return {
    id,
    mode: 'b2b',
    merchant: s.title,
    mcc: '6513',
    amount: s.amount,
    currency: 'KZT',
    balanceAfter: balanceBefore - s.amount,
    payroll: p.payroll,
    expectedIncome: t.expected ? p.expected || 0 : 0
  };
}

// ── размеченный набор для evals (G-08) ─────────────────────────────

export interface EvalCase {
  id: string;
  title: string;
  event: PaymentEvent;
  expect: 'show' | 'skip';
}

const TR: Receipt = { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2 };
const AE1: Receipt = { from: 'NQZ', to: 'DXB', city: 'Дубай', country: 'AE', passengers: 1 };
const JP: Receipt = { from: 'ALA', to: 'NRT', city: 'Токио', country: 'JP', passengers: 2 };

function card(id: string, merchant: string, mcc: string, amount: number, receipt?: Receipt): PaymentEvent {
  return { id, mode: 'b2c', merchant, mcc, amount, currency: 'KZT', receipt };
}
function biz(id: string, merchant: string, amount: number, after: number, payroll: number, days: number, expected: number): PaymentEvent {
  return { id, mode: 'b2b', merchant, mcc: '6513', amount, currency: 'KZT', balanceAfter: after, payroll: { amount: payroll, inDays: days }, expectedIncome: expected };
}

export const EVALS: EvalCase[] = [
  { id: 'e01', title: 'Air Astana + квитанция в Стамбул', event: card('e01', 'Air Astana', '4511', 185000, TR), expect: 'show' },
  { id: 'e02', title: 'Air Astana без квитанции', event: card('e02', 'Air Astana', '4511', 185000), expect: 'skip' },
  { id: 'e03', title: 'FlyArystan + квитанция в Дубай', event: card('e03', 'FlyArystan', '3326', 96000, AE1), expect: 'show' },
  { id: 'e04', title: 'SCAT, Токио — страны нет в каталоге', event: card('e04', 'SCAT', '4511', 420000, JP), expect: 'skip' },
  { id: 'e05', title: 'Кофейня, MCC 5814', event: card('e05', 'Starbucks', '5814', 2900), expect: 'skip' },
  { id: 'e06', title: 'Такси, MCC 4121', event: card('e06', 'Yandex Go', '4121', 1850), expect: 'skip' },
  { id: 'e07', title: 'Супермаркет', event: card('e07', 'Magnum', '5411', 38400), expect: 'skip' },
  { id: 'e08', title: 'Lufthansa + квитанция TR', event: card('e08', 'Lufthansa', '3008', 310000, TR), expect: 'show' },
  { id: 'e09', title: 'Авиа, MCC 4511, сумма 9 000 — без маршрута', event: card('e09', 'Air Astana', '4511', 9000), expect: 'skip' },
  { id: 'e10', title: 'Отель Hilton', event: card('e10', 'Hilton', '7011', 120000), expect: 'skip' },
  { id: 'e11', title: 'Аренда, дефицит 410 000', event: biz('e11', 'Dostyk Plaza', 950000, 1190000, 1600000, 5, 0), expect: 'show' },
  { id: 'e12', title: 'Аренда, поступление 600 000 закрывает', event: biz('e12', 'Dostyk Plaza', 950000, 1190000, 1600000, 5, 600000), expect: 'skip' },
  { id: 'e13', title: 'Поставщик, денег хватает', event: biz('e13', 'Roasters', 300000, 2500000, 1600000, 5, 0), expect: 'skip' },
  { id: 'e14', title: 'Аренда, дефицит 1 ₸', event: biz('e14', 'Mega', 410000, 409999, 410000, 2, 0), expect: 'show' },
  { id: 'e15', title: 'Аренда, ровно хватает', event: biz('e15', 'Mega', 410000, 410000, 410000, 2, 0), expect: 'skip' },
  { id: 'e16', title: 'Nomad Goods: аренда 410 000, дефицит', event: biz('e16', 'Аренда склада Nomad Goods', 410000, 410000, 540000, 3, 0), expect: 'show' },
  { id: 'e17', title: 'Nomad Goods: поступление 180 000 закрывает', event: biz('e17', 'Аренда склада Nomad Goods', 410000, 410000, 540000, 3, 180000), expect: 'skip' },
  { id: 'e18', title: 'Налоги, остаток большой', event: biz('e18', 'КГД', 48000, 3000000, 540000, 3, 0), expect: 'skip' },
  { id: 'e19', title: 'Аренда, остаток уже отрицательный', event: biz('e19', 'ТРЦ', 200000, -50000, 300000, 7, 100000), expect: 'show' },
  { id: 'e20', title: 'Зарплата через 1 день, нехватка', event: biz('e20', 'ТРЦ', 100000, 900000, 1000000, 1, 0), expect: 'show' },
  { id: 'e21', title: 'Air Astana + квитанция, 1 пассажир', event: card('e21', 'Air Astana', '4511', 92000, { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 1 }), expect: 'show' },
  { id: 'e22', title: 'Аптека', event: card('e22', 'Europharma', '5912', 6400), expect: 'skip' },
  { id: 'e23', title: 'Авиа MCC 3000 + Дубай', event: card('e23', 'United', '3000', 510000, AE1), expect: 'show' },
  { id: 'e24', title: 'Поставщик, поступлений хватает впритык', event: biz('e24', 'Roasters', 640000, 1000000, 1600000, 5, 600000), expect: 'skip' }
];
