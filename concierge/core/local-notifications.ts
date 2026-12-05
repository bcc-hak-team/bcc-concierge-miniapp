import type { FeedOp } from './data';
import type { PaymentEvent } from './engine';
import { plainCount } from './analytics';
import { personaById } from './data';
import { store } from './store';
import type { LocalNotification } from './store';

function eligible(): boolean {
  const p = store.prefs();
  return p.consent && p.hintsOn;
}

function stamp(): string {
  return new Date().toISOString();
}

function deliveryOps(ops: FeedOp[]): FeedOp[] {
  return ops.filter((op) => op.amount < 0 && (/glovo|wolt|delivery|достав/i.test(op.title + ' ' + op.subtitle) || op.mcc === '5814'));
}

function deliveryNotification(personaId: string, ops: FeedOp[]): LocalNotification | null {
  const deliveries = deliveryOps(ops);
  if (deliveries.length < 3) return null;
  const total = deliveries.reduce((sum, op) => sum + Math.abs(op.amount), 0);
  const spend = ops.filter((op) => op.amount < 0).reduce((sum, op) => sum + Math.abs(op.amount), 0);
  const share = spend ? Math.round((total / spend) * 100) : 0;
  const monthly = Math.round((total / 3) * 0.05 / 10) * 10;
  const merchants = Array.from(new Set(deliveries.map((op) => op.title))).join(', ');
  return {
    id: personaId + ':delivery:90d', kind: 'interest', rule: 'interest_cashback',
    title: 'Вы любите заказывать доставку',
    body: 'На доставку приходится ' + share + '% ваших расходов: ' + deliveries.length + ' заказов на ' + plainCount(total) + ' ₸ за 90 дней. По демо-условию кешбэка 5% вернулось бы около ' + plainCount(monthly) + ' ₸ в месяц.',
    evidence: [
      'Мерчанты: ' + merchants,
      deliveries.length + ' операций доставки за 90 дней',
      'Сумма заказов: ' + plainCount(total) + ' ₸',
      'Доля от расходов по ленте: ' + share + '%',
      'Оценка возврата рассчитана по демонстрационной ставке 5%'
    ],
    source: 'mock', target: 'services', cta: 'Посмотреть предложение', priority: 70, createdAt: stamp()
  };
}

function travelNotification(event: PaymentEvent, ops: FeedOp[]): LocalNotification | null {
  if (!event.receipt || event.mode !== 'b2c' || !store.categoryOn('travel')) return null;
  const flights = ops.filter((op) => op.amount < 0 && (op.mcc === '4511' || /air astana|flyarystan|авиа/i.test(op.title + ' ' + op.subtitle)));
  const city = event.receipt.city;
  return {
    id: event.id + ':travel', kind: 'transaction', rule: 'txn_travel',
    title: 'Вы любите путешествовать',
    body: 'Заметил поездку в ' + city + ' в операции ' + event.merchant + '. Подготовил варианты страховки и связи для маршрута.',
    evidence: [
      'Операция: ' + event.merchant + ' · MCC ' + event.mcc,
      'Сумма билетов: ' + plainCount(event.amount) + ' ₸',
      'Маршрут из данных симулятора: ' + event.receipt.from + ' → ' + event.receipt.to + ' · ' + city,
      'В ленте ' + flights.length + ' операций с авиакомпаниями'
    ],
    source: 'mock', target: 'chat', cta: 'Обсудить поездку', priority: 100, createdAt: stamp()
  };
}

function cashgapNotification(event: PaymentEvent): LocalNotification | null {
  if (event.mode !== 'b2b' || event.balanceAfter === undefined || !event.payroll || !store.categoryOn('cashgap')) return null;
  const after = event.balanceAfter - event.payroll.amount + (event.expectedIncome || 0);
  if (after >= 0) return null;
  const deficit = Math.abs(after);
  return {
    id: event.id + ':cashgap', kind: 'transaction', rule: 'txn_large',
    title: 'Платёж может создать кассовый разрыв',
    body: 'После аренды и зарплаты через ' + event.payroll.inDays + ' дн. не хватит ' + plainCount(deficit) + ' ₸. Проверил план поступлений в демо-сценарии.',
    evidence: [
      'Платёж: ' + event.merchant + ' · ' + plainCount(event.amount) + ' ₸',
      'Остаток после платежа: ' + plainCount(event.balanceAfter) + ' ₸',
      'Ближайшая зарплата: ' + plainCount(event.payroll.amount) + ' ₸ через ' + event.payroll.inDays + ' дн.',
      'Ожидаемые поступления учтены: ' + plainCount(event.expectedIncome || 0) + ' ₸',
      'Расчёт дефицита: ' + plainCount(deficit) + ' ₸'
    ],
    source: 'mock', target: 'afford', cta: 'План до зарплаты', priority: 90, createdAt: stamp()
  };
}

/** Формирует уведомления исключительно по локальной ленте и правилам демо. */
export function refreshLocalNotifications(personaId: string, event?: PaymentEvent): LocalNotification[] {
  if (!eligible()) return store.notifications();
  const persona = personaById(personaId);
  const ops = store.feed(personaId);
  const items: LocalNotification[] = [];
  if (persona.mode === 'b2c') {
    const delivery = deliveryNotification(personaId, ops);
    if (delivery) items.push(delivery);
    if (event) {
      const travel = travelNotification(event, ops);
      if (travel) items.push(travel);
    }
  } else if (event) {
    const cashgap = cashgapNotification(event);
    if (cashgap) items.push(cashgap);
  }
  items.forEach((item) => store.addNotification(item));
  return store.notifications();
}

export function localNotificationUrl(target: LocalNotification['target']): string {
  const routes: Record<string, string> = {
    chat: '/concierge/pages/chat/index',
    money: '/concierge/pages/money/index',
    family: '/concierge/pages/family/index?tab=1',
    afford: '/concierge/pages/afford/index',
    services: '/concierge/pages/services/index'
  };
  return routes[target] || '';
}
