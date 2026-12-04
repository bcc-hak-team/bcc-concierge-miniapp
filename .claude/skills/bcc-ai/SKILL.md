---
name: bcc-ai
description: Use when adding AI to the mini-app (track 2) — chat, assistants, smart forms, summaries, voice input, photo/receipt recognition, streaming answers — or when connecting, deploying or debugging the team's model backend (OpenAI, Anthropic, Gemini, DeepSeek). Covers the ai.ask contract, server/ai-proxy, key safety and BCC KZ limits.
---

# AI в мини-приложении

## Контракт

```ts
import { ai } from '@shared/api/ai';

const answer = await ai.ask([
  { role: 'user', content: 'Сколько я потратил на кафе?' }
]);
answer.content; // текст ответа
```

Под капотом — запрос MTK `askAi` (`src/shared/api/ai/askAi.ts`): `POST {env.aiBaseUrl}/chat { messages } → { content }`.

- Моки включены (по умолчанию, пока `env.aiBaseUrl` пустой) → отвечает мок `askAi.mock.ts`, без сети и ключей.
- Свой бэкенд: пропишите адрес в `src/shared/api/env.ts` (`aiBaseUrl`) и выключите «Ответы из моков» на экране «Мосты платформы». Моки и выключенные моки без адреса — экран покажет ошибку, а не упадёт.
- Нужен другой запрос (разбор чека, суммаризация) — новый `createQuery` рядом с `askAi` со своим моком, см. скилл `bcc-state`.

## Ключи — только на бэкенде

Всё, что лежит в мини-приложении, можно достать из пакета. **Ключ модели никогда не кладём в мини-приложение**, ни в код, ни в конфиг. Мини-приложение ходит в бэкенд команды, бэкенд — в модель.

Пример бэкенда — `server/ai-proxy/server.mjs` (Node, без зависимостей):

```bash
cd server/ai-proxy && ANTHROPIC_API_KEY=... node server.mjs
```

Разверните его на хостинге с HTTPS и пропишите адрес в `env.aiBaseUrl`. Прокси принимает только роли `user`/`assistant` — системный промпт задаёт сервер, не клиент.

## Прокси `server/ai-proxy`

- Протокол: `POST /chat { messages: [{ role, content }] }` → `200 { content }`. От 1 до 50 сообщений, тело до 64 КБ.
- Ответы с ошибкой: `400` (неверный `messages`), `404` (не тот путь), `413` (слишком большое тело), `502 { error: 'модель недоступна' }` (модель ответила ошибкой — проверьте ключ и `MODEL`).
- Переменные окружения: `ANTHROPIC_API_KEY` (обязательна), `MODEL`, `PORT` (8787). Системный промпт — константа `SYSTEM` в `server.mjs`.
- Другой провайдер (OpenAI, Gemini, DeepSeek) — замените функцию `callModel(messages)`: она получает историю и возвращает строку.
- Телефон не видит `localhost` вашего ноутбука. Для проверки на телефоне бэкенд должен быть доступен из интернета: хостинг с HTTPS или туннель.
- В BCC KZ ответ не 2xx приходит отказом с `error: 19` — как его разобрать через MTK, см. скилл `bcc-state`, «Ошибки запроса».

## Ограничения платформы

- `my.request` не стримит: ответ приходит целиком. Показывай состояние «Думает…» (`spinner`) и блокируй повторную отправку.
- Таймаут — `env.aiTimeoutMs` (60 с).
- Ошибки сети и модели показывай пользователю текстом, не роняй экран.
- Тест на запрос без сети — `tests/askAi.test.ts`.

## Рецепты

**Ответ по кусочкам.** `ai.ask` ждёт ответ целиком. Чтобы текст появлялся по словам, нужен WebSocket к своему бэкенду: `device.openSocket(url, { onMessage })` (пример — скилл `bcc-platform`, `device.md`). Прокси из стартера WebSocket не умеет — это доработка бэкенда.

**Умная форма (текст → поля).** Пусть бэкенд просит модель вернуть только JSON и сам его проверяет; экран не доверяет ответу:

```ts
const answer = await ai.ask([{ role: 'user', content: 'переведи маме 5000' }]);
let parsed: { recipient?: string; amount?: number } = {};
try { parsed = JSON.parse(answer.content); } catch (e) { console.error('[smart-form] не JSON', e); }
if (typeof parsed.amount === 'number' && parsed.amount > 0) {
  this.setData({ recipient: parsed.recipient || '', amount: parsed.amount });   // дальше — подтверждение человеком
}
```

**Голос → вопрос.** `device.record(seconds)` → `device.upload(url, rec.path, { name: 'audio', fileType: 'audio' })` → распознавание (Whisper, Gemini) на бэкенде → текст в `ai.ask`. На телефоне распознавания речи нет.

**Фото → разбор.** `device.pickPhoto()` → `device.upload(...)` → vision-модель на бэкенде → JSON с позициями. OCR на телефоне нет.

**Мок под свой сценарий.** Ответы мока — `src/shared/api/ai/askAi.mock.ts`; поменяйте его под свой кейс, чтобы демо работало без сети.

## Идеи для трека 2

- Ассистент по операциям: бэкенд добавляет в промпт выписку (мок), модель отвечает на вопросы.
- Умная форма: пользователь пишет «переведи маме 5000», модель возвращает JSON `{ recipient, amount }`, экран заполняет форму и просит подтверждение. Действие с деньгами всегда подтверждает человек.
- Разбор чека: фото → бэкенд с vision-моделью → позиции счёта.

Пример экрана — `cases/t2-ai/pages/assistant`.
