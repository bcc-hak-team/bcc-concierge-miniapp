# ai-proxy

Минимальный бэкенд для AI-кейсов: держит ключ модели у себя, мини-приложению отдаёт только ответ.

```bash
ANTHROPIC_API_KEY=... node server.mjs
```

- Протокол: `POST /chat { "messages": [{ "role": "user", "content": "…" }] }` → `{ "content": "…" }`.
- Модель — переменная `MODEL`, порт — `PORT` (8787).
- Другая модель: поменяйте функцию `callModel()`.
- Разверните на хостинге с HTTPS и пропишите адрес в `src/shared/api/env.ts` (`aiBaseUrl`).
