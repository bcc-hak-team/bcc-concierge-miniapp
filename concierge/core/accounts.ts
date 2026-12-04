// Счета клиента: карты, текущий счёт, депозиты (демо-данные).
// Основная карта — это баланс персоны в store; остальные живут в сессии.
// parseMove разбирает фразу «переведи 100 тысяч с карты на депозит».

import { parseAmount } from './agent';

export type AccountKind = 'card' | 'account' | 'deposit';

export interface Account {
  id: string;
  kind: AccountKind;
  name: string;
  last: string;
  brand: string;
  balance: number;
  /** Ставка депозита, % годовых (демо). */
  rate?: number;
  tone: 'green' | 'gray' | 'red' | 'dark' | 'gold' | 'blue';
  /** id счёта на бэкенде. id выше — роль счёта (main, saving…), её понимает разбор фраз. */
  remoteId?: string;
}

/** Счета кроме основной карты, по режиму персоны. */
export function extraAccounts(mode: 'b2c' | 'b2b'): Account[] {
  if (mode === 'b2b') {
    return [
      { id: 'bizcard', kind: 'card', name: 'Бизнес-карта', last: '5530', brand: 'VISA', balance: 312400, tone: 'green' },
      { id: 'overnight', kind: 'deposit', name: 'Депозит «Овернайт»', last: '7781', brand: 'KZT', balance: 3500000, rate: 13.5, tone: 'gold' }
    ];
  }
  return [
    { id: 'bccpay', kind: 'card', name: '#bccpay', last: '7704', brand: 'VISA', balance: 55359, tone: 'gray' },
    { id: 'gold', kind: 'card', name: '#GoldCard', last: '3412', brand: 'UPI', balance: 20298, tone: 'red' },
    { id: 'current', kind: 'account', name: 'Текущий счёт', last: '0412', brand: 'KZT', balance: 312000, tone: 'blue' },
    { id: 'saving', kind: 'deposit', name: 'Депозит «Накопительный»', last: '9001', brand: 'KZT', balance: 1250000, rate: 14, tone: 'gold' }
  ];
}

export interface Move {
  fromId: string;
  toId: string;
  amount: number;
}

interface Mention {
  id: string;
  at: number;
}

/** Где во фразе упомянут каждый счёт. */
function mentions(t: string, accounts: Account[]): Mention[] {
  const out: Mention[] = [];
  const find = (re: RegExp, id: string) => {
    const m = re.exec(t);
    if (m && accounts.some((a) => a.id === id)) out.push({ id, at: m.index });
  };
  find(/bccpay|бсс ?пэй|бцц ?пей/, 'bccpay');
  find(/gold|голд/, 'gold');
  find(/текущ|сч[её]т(?!ов)/, 'current');
  find(/депозит|вклад|копилк|накопит|овернайт/, accounts.some((a) => a.id === 'overnight') ? 'overnight' : 'saving');
  find(/бизнес-карт|бизнес карт/, 'bizcard');
  // «карта» без уточнения — основная карта
  const card = /карт(?!а ?(bcc|gold))/.exec(t);
  if (card && !out.some((m) => m.id === 'bccpay' || m.id === 'gold' || m.id === 'bizcard')) out.push({ id: 'main', at: card.index });
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Перевод между своими счетами. Возвращает null, если это не он.
 * «с X на Y», «пополни депозит 100 тысяч» (с основной карты),
 * «сними с депозита 50 тысяч» (на основную карту).
 */
export function parseMove(text: string, accounts: Account[]): Move | null {
  const t = text.toLowerCase().replace(/ё/g, 'е');
  if (!/переведи|перевед|перекин|пополни|сними|снять|положи|отправь|перечисл|закинь/.test(t)) return null;
  const ms = mentions(t, accounts);
  if (!ms.length) return null;
  const amount = parseAmount(text);
  const prepBefore = (at: number): string => {
    const head = t.slice(Math.max(0, at - 5), at);
    if (/(^|\s)(с|со|из)\s*$/.test(head)) return 'from';
    if (/(^|\s)(на|в)\s*$/.test(head)) return 'to';
    return '';
  };
  let fromId = '';
  let toId = '';
  ms.forEach((m) => {
    const p = prepBefore(m.at);
    if (p === 'from' && !fromId) fromId = m.id;
    else if (p === 'to' && !toId) toId = m.id;
  });
  if (/пополни|положи|закинь/.test(t) && !toId) toId = ms[0].id;
  if (/сними|снять/.test(t) && !fromId) fromId = ms[0].id;
  if (!fromId && toId) fromId = toId === 'main' ? (accounts.some((a) => a.id === 'current') ? 'current' : accounts[1].id) : 'main';
  if (!toId && fromId) toId = fromId === 'main' ? (accounts.some((a) => a.id === 'saving') ? 'saving' : accounts[accounts.length - 1].id) : 'main';
  if (!fromId || !toId || fromId === toId) return null;
  return { fromId, toId, amount };
}
