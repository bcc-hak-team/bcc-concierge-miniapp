// Запрос к AI-бэкенду команды на MTK: POST {aiBaseUrl}/chat { messages } → { content }.
// Ключ модели живёт ТОЛЬКО на бэкенде (пример — server/ai-proxy).
// Мок рядом (askAi.mock.ts): отвечает, пока включён рубильник моков.

import { mtkFactory } from '@bcc/mini-toolkit-query';
import { env } from '../env';
import { askAiMock } from './askAi.mock';
import type { AiAnswer, AiMessage } from './types';

interface AskAiDTO {
  content?: unknown;
}

const askAi = mtkFactory.createQuery<{ messages: AiMessage[] }, AiAnswer, AskAiDTO>((payload) => ({
  name: 'askAi',
  query: {
    method: 'POST',
    url: `${env.aiBaseUrl}/chat`,
    headers: { 'Content-Type': 'application/json' },
    data: { messages: payload.messages },
    timeout: env.aiTimeoutMs
  },
  transformResponse: (response) => {
    const content = response.data && response.data.content;
    if (typeof content !== 'string') throw new Error('ai-empty-answer');
    return { content };
  }
}));

askAi.mock(askAiMock);

export default askAi;
