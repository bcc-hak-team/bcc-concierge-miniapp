---
name: bcc-cases
description: Use when the team picks its track, wants to remove example cases it does not need, or asks what the example cases show.
---

# Кейсы стартера

| Кейс | Трек | Папка | Что показывает |
|---|---|---|---|
| Оплата | 1 | `cases/t1-payments/pages/pay` | сумма → платёжная шторка → все исходы |
| Счёт в ресторане | 1 | `cases/t1-payments/pages/bill` | выбор позиций, чаевые, оплата своей части |
| AI-помощник | 2 | `cases/t2-ai/pages/assistant` | чат через `ai.ask`, мок и бэкенд |
| Мосты платформы | 3 | `cases/t3-platform/pages/bridges` | вызовы мостов, переключение сценариев моков |
| Согласия | 3 | `cases/t3-platform/pages/consent` | обязательные и необязательные согласия |

## «Убери кейсы, кроме X»

Для каждого убираемого кейса — три места, все обязательны:

1. Удалить папку экрана (или всю папку кейса `cases/<id>/`, если в ней больше ничего не остаётся).
2. Удалить строки его экранов из `pages` в `app.json`.
3. Удалить строку из `demo/home/tracks.ts`; пустой трек — удалить целиком (он пропадёт с витрины). Витрина `demo/` команде не обязательна: когда своя главная `pages/index` готова, `demo/home` и `demo/track` можно убрать из `app.json` и удалить.

**Не удалять** `cases/t3-platform/pages/bridges`, если команда пользуется моками оплаты или гео: на этом экране переключаются их сценарии. Если удаляете — скажите команде, что исходы моков тогда меняются только в `src/shared/api/platform/bridgeScenarios.ts` (DEFAULTS).

`src/shared` не трогать: им пользуются все кейсы.

После удаления: `npm run typecheck` и открыть приложение в BCCGalaxy — главная и страницы треков без битых ссылок.
