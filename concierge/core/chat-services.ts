// Быстрые сервисы чата: бронь авиа и ЖД билетов, заказ в BCC Mall и погашение
// кредита. Каталоги, рейсы и кредиты — демоданные. Списание делает экран чата,
// и только после подтверждения пользователя.

import { plain, dayMonth, addDays } from './engine';

export type ServiceKind = 'air' | 'rail' | 'mall' | 'loan';
/** Сделка с бэкенда бывает ещё переводом и оплатой счёта. */
export type DealKind = ServiceKind | 'transfer' | 'bill' | 'deposit';

export interface ServiceOption {
  id: string;
  /** deposit — вклад с бэкенда: выбор готовит черновик открытия. */
  kind: ServiceKind | 'deposit';
  title: string;
  sub: string;
  price: number;
  priceText: string;
  badge: string;
}

/** Готовая к подтверждению операция: что списываем, сколько и за что. */
export interface Deal {
  kind: DealKind;
  /** id варианта или кредита — по нему экран находит операцию повторно. */
  ref: string;
  title: string;
  lines: string[];
  amount: number;
  amountText: string;
  cta: string;
  /** Получатель в ленте операций. */
  merchant: string;
  icon: string;
  /** Черновик на бэкенде: деньги двигает только POST /drafts/{id}/confirm. */
  draftId?: string;
  /** Антифрод просит проверить получателя — подтверждение с ack_risk. */
  risk?: boolean;
}

export interface Loan {
  id: string;
  name: string;
  /** Остаток основного долга. */
  debt: number;
  payment: number;
  rate: string;
  /** День месяца для платежа. */
  day: number;
}

// ── билеты ───────────────────────────────────────────────────────────

interface TripRow {
  id: string;
  carrier: string;
  code: string;
  route: string;
  dep: string;
  arr: string;
  price: number;
  badge: string;
}

const AIR: TripRow[] = [
  { id: 'air-kc851', carrier: 'Air Astana', code: 'KC 851', route: 'Алматы → Астана', dep: '07:10', arr: '08:50', price: 38900, badge: 'Быстрее всего' },
  { id: 'air-dv705', carrier: 'SCAT', code: 'DV 705', route: 'Алматы → Астана', dep: '12:40', arr: '14:25', price: 29500, badge: 'Дешевле' },
  { id: 'air-fs7123', carrier: 'FlyArystan', code: 'FS 7123', route: 'Алматы → Астана', dep: '19:15', arr: '21:00', price: 24700, badge: 'Лоукост · без багажа' }
];

const RAIL: TripRow[] = [
  { id: 'rail-talgo', carrier: 'Тальго', code: 'поезд 1', route: 'Алматы → Астана', dep: '18:30', arr: '07:10', price: 21400, badge: 'Купе · ночной' },
  { id: 'rail-hyundai', carrier: 'Hyundai Rotem', code: 'поезд 9', route: 'Алматы → Астана', dep: '07:45', arr: '20:05', price: 12800, badge: 'Сидячий · дневной' },
  { id: 'rail-kaz', carrier: 'КТЖ', code: 'поезд 13', route: 'Алматы → Астана', dep: '15:20', arr: '09:40', price: 9600, badge: 'Плацкарт' }
];

function tripDate(now: Date): string {
  return dayMonth(addDays(now, 1));
}

export function ticketOptions(kind: 'air' | 'rail', now: Date): ServiceOption[] {
  const list = kind === 'air' ? AIR : RAIL;
  const date = tripDate(now);
  return list.map((t) => ({
    id: t.id,
    kind,
    title: t.carrier + ' · ' + t.code,
    sub: t.route + ' · ' + date + ', ' + t.dep + ' → ' + t.arr,
    price: t.price,
    priceText: plain(t.price),
    badge: t.badge
  }));
}

// ── BCC Mall ─────────────────────────────────────────────────────────

const MALL = [
  { id: 'mall-iphone', title: 'iPhone 16, 128 ГБ', sub: 'Рассрочка 0-0-12 · 41 666 ₸/мес', price: 499990, badge: 'Хит' },
  { id: 'mall-airpods', title: 'AirPods Pro 2', sub: 'Доставка завтра · кешбэк 5%', price: 119990, badge: 'Кешбэк 5%' },
  { id: 'mall-dyson', title: 'Пылесос Dyson V12', sub: 'Рассрочка 0-0-6 · 46 665 ₸/мес', price: 279990, badge: 'Рассрочка' },
  { id: 'mall-coffee', title: 'Кофемашина De’Longhi Magnifica', sub: 'Доставка 1–2 дня', price: 189990, badge: 'Для офиса' }
];

export function mallOptions(): ServiceOption[] {
  return MALL.map((m) => ({ id: m.id, kind: 'mall' as ServiceKind, title: m.title, sub: m.sub, price: m.price, priceText: plain(m.price), badge: m.badge }));
}

// ── кредиты ──────────────────────────────────────────────────────────

const LOANS: Record<string, Loan> = {
  aigerim: { id: 'loan-aigerim', name: 'Кредит наличными', debt: 1240000, payment: 68500, rate: '21,5%', day: 15 },
  daniyar: { id: 'loan-daniyar', name: 'Ипотека «7-20-25»', debt: 14300000, payment: 142000, rate: '7%', day: 20 },
  coffee: { id: 'loan-coffee', name: 'Бизнес-кредит «Даму»', debt: 6800000, payment: 410000, rate: '12%', day: 10 },
  flowers: { id: 'loan-flowers', name: 'Оборотный кредит', debt: 2100000, payment: 196000, rate: '17%', day: 8 }
};

/** Погашения за сессию: демо-остаток долга уменьшается после подтверждения. */
const paid: Record<string, number> = {};

export function loanOf(personaId: string): Loan | null {
  const l = LOANS[personaId];
  if (!l) return null;
  const debt = Math.max(0, l.debt - (paid[l.id] || 0));
  return { ...l, debt, payment: Math.min(l.payment, debt) };
}

export function payLoan(personaId: string, amount: number): void {
  const l = LOANS[personaId];
  if (l) paid[l.id] = (paid[l.id] || 0) + amount;
}

export function resetLoans(): void {
  Object.keys(paid).forEach((k) => delete paid[k]);
}

export function nextPaymentDate(day: number, now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), day);
  return d.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() ? new Date(now.getFullYear(), now.getMonth() + 1, day) : d;
}

// ── сделки ───────────────────────────────────────────────────────────

export function dealForOption(opt: ServiceOption): Deal {
  if (opt.kind === 'mall') {
    return {
      kind: 'mall',
      ref: opt.id,
      title: 'Заказ в BCC Mall',
      lines: [opt.title, opt.sub, 'Доставка по адресу из профиля · оплата с основного счёта'],
      amount: opt.price,
      amountText: opt.priceText,
      cta: 'Оформить заказ · ' + opt.priceText,
      merchant: 'BCC Mall',
      icon: 'B'
    };
  }
  return {
    kind: opt.kind,
    ref: opt.id,
    title: opt.kind === 'air' ? 'Бронь авиабилета' : 'Бронь ЖД билета',
    lines: [opt.title, opt.sub, '1 пассажир · ' + opt.badge],
    amount: opt.price,
    amountText: opt.priceText,
    cta: 'Забронировать · ' + opt.priceText,
    merchant: opt.title,
    icon: opt.kind === 'air' ? '✈' : 'Ж'
  };
}

export function loanDeal(personaId: string, full: boolean): Deal | null {
  const l = loanOf(personaId);
  if (!l || !l.debt) return null;
  const amount = full ? l.debt : l.payment;
  return {
    kind: 'loan',
    ref: l.id + (full ? ':full' : ':pay'),
    title: full ? 'Полное досрочное погашение' : 'Ежемесячный платёж',
    lines: [l.name + ' · ' + l.rate, 'Остаток долга ' + plain(l.debt), full ? 'Кредит будет закрыт' : 'После платежа останется ' + plain(l.debt - amount)],
    amount,
    amountText: plain(amount),
    cta: (full ? 'Погасить · ' : 'Внести платёж · ') + plain(amount),
    merchant: l.name,
    icon: '%'
  };
}

export function optionById(id: string, now: Date): ServiceOption | null {
  const all = ticketOptions('air', now).concat(ticketOptions('rail', now), mallOptions());
  return all.filter((o) => o.id === id)[0] || null;
}

/** Код брони или заказа для экрана «готово». */
export function bookingCode(kind: DealKind, now: Date): string {
  const prefix = kind === 'air' ? 'AIR' : kind === 'rail' ? 'KTZ' : kind === 'mall' ? 'MALL' : 'PAY';
  return 'DEMO-' + prefix + '-' + String(now.getTime()).slice(-5);
}
