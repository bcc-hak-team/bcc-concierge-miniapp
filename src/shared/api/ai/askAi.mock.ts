// Мок AI-бэкенда: тот же контракт, что у настоящего (тело { content }), ответ
// по ключевым словам. MTK прогоняет его через тот же transformResponse.

import type { AiMessage } from './types';

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const replyTo = (text: string): string => {
  const t = text.toLowerCase();
  if (t.includes('кэшбэк') || t.includes('кешбэк')) return 'Кэшбэк начисляется до 5-го числа следующего месяца. Покажу подходящие категории?';
  if (t.includes('перевод')) return 'Могу подготовить перевод: скажите получателя и сумму.';
  if (t.includes('привет')) return 'Здравствуйте! Я AI-помощник. Чем помочь?';
  return `Это ответ мока на «${text}». Подключите свой бэкенд в src/shared/api/env.ts (aiBaseUrl) и выключите моки на экране «Мосты платформы».`;
};

export async function askAiMock(payload: { messages: AiMessage[] }) {
  await delay(700);
  const last = payload.messages.slice().reverse().find((m) => m.role === 'user');
  return { body: { content: replyTo(last ? last.content : '') }, status: 200 };
}
