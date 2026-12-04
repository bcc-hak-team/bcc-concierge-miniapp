import { env } from '../env';
import { readMocksEnabled } from '../mocks';
import askAi from './askAi';
import type { AiAnswer, AiMessage, IAiClient } from './types';

// Контракт для экранов: ai.ask(messages). Под капотом — запрос MTK askAi:
// при включённых моках отвечает мок, при выключенных — бэкенд из env.aiBaseUrl.
export const ai: IAiClient = {
  ask(messages: AiMessage[]): Promise<AiAnswer> {
    if (!readMocksEnabled() && !env.aiBaseUrl) {
      return Promise.reject(new Error('Моки выключены, а адрес бэкенда не задан (env.aiBaseUrl)'));
    }
    return askAi.useQuery({ messages });
  }
};

export { askAi };
export type { AiMessage, AiAnswer, IAiClient } from './types';
