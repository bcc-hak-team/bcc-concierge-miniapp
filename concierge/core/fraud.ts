// S-05 · антифрод-триггеры. В проде скоринг делает риск-сервис банка, а консьерж
// только показывает его решение и признаки. Здесь — его симулятор на устройстве:
// те же правила и веса, чтобы демо срабатывало само, без кнопки «Антифрод».

import { plain } from './engine';

export interface TransferEvent {
  id: string;
  payee: string;
  /** Карта/банк получателя для показа. */
  channel: string;
  amount: number;
  /** Средний перевод клиента за 90 дней. */
  usual: number;
  /** Получатель новый: переводов ему не было. */
  payeeNew: boolean;
  /** Идёт входящий звонок с незнакомого номера, минут; 0 — нет. */
  callMin: number;
  comment: string;
  /** Вход с нового устройства за последние сутки. */
  newDevice: boolean;
  /** Чей профиль: свой или мамы (доверенность, I-12). */
  owner: 'self' | 'mom';
  /** Откуда пришёл триггер: платёж на главной или план в чате. */
  source: 'home' | 'chat';
}

export interface FraudSignal {
  id: string;
  w: number;
  title: string;
  hint: string;
}

export type FraudStatus = 'allow' | 'confirm' | 'held';

export interface FraudCase {
  event: TransferEvent;
  score: number;
  status: FraudStatus;
  code: string;
  signals: FraudSignal[];
  /** Номер кейса в риск-сервисе бэкенда; нет — решение принято на телефоне. */
  caseId?: string;
  source?: 'live' | 'demo';
}

/** Слова, которые мошенники диктуют жертве. */
export const SCAM_WORDS = /безопасн\S* сч|сотрудник\S* банк|кнб|полици|служба безопасност|код из смс|задекларир|страхов\S* сч/i;

/** Пороги: ≥ 60 — удержание, 30–59 — спросить «точно вы?», ниже — пропустить. */
export const HOLD_AT = 60;
export const CONFIRM_AT = 30;

export function fraudCheck(e: TransferEvent): FraudCase {
  const signals: FraudSignal[] = [];
  if (e.payeeNew) signals.push({ id: 'new', w: 35, title: 'Новый получатель', hint: 'Раньше переводов ему не было' });
  const k = e.usual > 0 ? e.amount / e.usual : 0;
  if (k >= 5) signals.push({ id: 'amount', w: 25, title: 'Сумма в ' + Math.round(k) + ' раз выше обычной', hint: 'Средний перевод — ' + plain(e.usual) });
  if (e.callMin > 0) signals.push({ id: 'call', w: 20, title: 'Перевод во время звонка', hint: 'Входящий ' + e.callMin + ' мин с незнакомого номера' });
  if (SCAM_WORDS.test(e.comment)) signals.push({ id: 'words', w: 12, title: 'В тексте — фраза мошенников', hint: '«' + e.comment + '»' });
  if (e.newDevice) signals.push({ id: 'device', w: 15, title: 'Новое устройство', hint: 'Вход с нового телефона менее суток назад' });
  const score = Math.min(100, signals.reduce((s, x) => s + x.w, 0));
  const status: FraudStatus = score >= HOLD_AT ? 'held' : score >= CONFIRM_AT ? 'confirm' : 'allow';
  const code = status === 'held' ? 'ON_HOLD' : status === 'confirm' ? 'STEP_UP' : 'ALLOW';
  return { event: e, score, status, code, signals };
}

/** Демо-триггер для главной: перевод «на безопасный счёт» во время звонка. */
export function scamTransfer(owner: 'self' | 'mom'): TransferEvent {
  return {
    id: 'tr-' + Date.now().toString(36),
    payee: 'Ахметов Р.',
    channel: 'Карта другого банка •• 9921',
    amount: owner === 'mom' ? 300000 : 480000,
    usual: owner === 'mom' ? 40000 : 80000,
    payeeNew: true,
    callMin: 7,
    comment: 'на безопасный счёт',
    newDevice: false,
    owner,
    source: 'home'
  };
}
