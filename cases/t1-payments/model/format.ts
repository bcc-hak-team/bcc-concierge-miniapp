// Форматирование для экранов трека 1: суммы с пробелами, история оплат в строки.

import type { Payment } from './paymentsStore';

export const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const time = (at: number) => {
  const d = new Date(at);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function toHistoryVM(history: readonly Payment[]) {
  return history.map((p) => ({ id: p.id, title: p.title, amountText: fmt(p.amount), timeText: time(p.at) }));
}
