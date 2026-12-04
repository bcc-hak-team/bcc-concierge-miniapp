import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { ai } from '@shared/api/ai';
import type { AiMessage } from '@shared/api/ai';
import { readMocksEnabled } from '@shared/api/mocks';

// Сообщение на экране: id — ключ списка (a:key). *this годится только для
// строк и чисел — с объектами рендер падает при добавлении элемента.
type ChatMessage = AiMessage & { id: number };
let nextId = 1;
const msg = (role: AiMessage['role'], content: string): ChatMessage => ({ id: nextId++, role, content });

// Чат с моделью. Экран знает только контракт ai.ask(messages): при включённых
// моках отвечает мок, при выключенных — ваша модель (src/shared/api/env.ts).
// my.request не стримит ответ, поэтому показываем «Думает…» до ответа целиком.

BccPage({
  data: {
    mode: '',
    messages: [msg('assistant', 'Здравствуйте! Чем помочь?')] as ChatMessage[],
    hints: ['Как работает кэшбэк?', 'Сделай перевод'],
    draft: '',
    thinking: false
  },

  onShow() {
    this.setData({ mode: readMocksEnabled() ? 'Мок — подключите бэкенд' : 'Модель команды' });
  },

  onDraft(value: string) {
    this.setData({ draft: value });
  },

  onHint(e: { currentTarget: { dataset: { name: string } } }) {
    this.send(e.currentTarget.dataset.name);
  },

  onSend() {
    this.send(this.data.draft);
  },

  async send(text: string) {
    const content = (text || '').trim();
    if (!content || this.data.thinking) return;

    const messages = [...this.data.messages, msg('user', content)];
    this.setData({ messages, draft: '', thinking: true });

    try {
      const answer = await ai.ask(messages.map((m) => ({ role: m.role, content: m.content })));
      this.setData({ messages: [...messages, msg('assistant', answer.content)] });
    } catch (e) {
      this.setData({
        messages: [...messages, msg('assistant', `Не получилось ответить: ${(e as Error).message}`)]
      });
    } finally {
      this.setData({ thinking: false });
    }
  }
});
