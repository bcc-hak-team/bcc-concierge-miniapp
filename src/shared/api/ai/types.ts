// Контракт AI. Экраны знают только его — какая модель и где она живёт, решает
// реализация (мок или HTTP к бэкенду команды).

export type AiRole = 'user' | 'assistant' | 'system';

export interface AiMessage {
  role: AiRole;
  content: string;
}

export interface AiAnswer {
  content: string;
}

export interface IAiClient {
  /** История диалога целиком → ответ ассистента. */
  ask(messages: AiMessage[]): Promise<AiAnswer>;
}
