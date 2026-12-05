// Мок AI-бэкенда: тот же контракт, что у настоящего (тело { content }), ответ
// по ключевым словам. MTK прогоняет его через тот же transformResponse.

import type { AiMessage } from './types';

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const replyTo = (text: string): string => {
  const t = text.toLowerCase();
  if (t.includes('кэшбэк') || t.includes('кешбэк')) return 'В демо расчёт кешбэка условный. Могу показать категории и операции, которые вошли в оценку.';
  if (t.includes('перевод')) return 'Могу подготовить перевод: скажите получателя и сумму.';
  if (t.includes('привет')) return 'Здравствуйте! Я AI-помощник. Чем помочь?';
  return `Я посмотрел демо-сценарии. Могу помочь с расходами, поездками, переводами между своими счетами и защитой от подозрительных операций. Спросите конкретнее: «Сколько ушло на доставку?»`;
};

export async function askAiMock(payload: { messages: AiMessage[] }) {
  await delay(700);
  const last = payload.messages.slice().reverse().find((m) => m.role === 'user');
  return { body: { content: replyTo(last ? last.content : '') }, status: 200 };
}
