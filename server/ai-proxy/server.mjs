// Пример прокси для AI: держит ключ модели у себя и отдаёт мини-приложению
// только ответ. Запуск: ANTHROPIC_API_KEY=... node server.mjs
// Разверните на любом хостинге с HTTPS и пропишите адрес в src/shared/api/env.ts.
//
// Протокол с мини-приложением: POST /chat { messages: [{role, content}] } → { content }.
// Пример на Claude (Messages API); на другую модель меняется только callModel().

import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const SYSTEM = 'Ты — AI-помощник в банковском суперприложении BCC. Отвечай кратко, по-русски.';

if (!KEY) {
  console.error('Нужна переменная окружения ANTHROPIC_API_KEY');
  process.exit(1);
}

async function callModel(messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM,
      // system-сообщения от клиента не принимаем: роль задаёт только сервер.
      messages: messages.filter((m) => m.role === 'user' || m.role === 'assistant')
    })
  });
  if (!res.ok) throw new Error(`model ${res.status}`);
  const data = await res.json();
  return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

const MAX_BODY = 64 * 1024;

createServer(async (req, res) => {
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST' || req.url !== '/chat') return send(404, { error: 'not found' });

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return send(413, { error: 'too large' });
  }
  try {
    const { messages } = JSON.parse(raw);
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 50) {
      return send(400, { error: 'messages: от 1 до 50' });
    }
    const valid = messages.every(
      (m) => m && typeof m.content === 'string' && m.content.length <= 4000 && typeof m.role === 'string'
    );
    if (!valid) return send(400, { error: 'неверный формат messages' });
    send(200, { content: await callModel(messages) });
  } catch (e) {
    console.error(e);
    send(502, { error: 'модель недоступна' });
  }
}).listen(PORT, () => console.log(`ai-proxy: http://localhost:${PORT}/chat`));
