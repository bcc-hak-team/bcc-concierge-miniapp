---
name: bcc-platform
description: Use when a screen needs something from the BCC superapp (user identity, sign-in, payment sheet, share, settings) or from the phone (QR scanner, camera, video, files, PDF, contacts, call, geolocation, microphone, audio, upload/download, WebSocket, clipboard, vibration, date picker, action sheet, storage), when deciding whether a feature is possible in BCC KZ at all (biometrics, OCR, speech, maps, push), when adding a tool to the «Инструменты» catalog, or when wiring the platform SDK bcc-sandbox-sdk (the sandbox app «bcc sandbox»).
---

# Платформа и телефон

Экраны **никогда** не зовут `my.*` напрямую. Три входа:

| Что нужно | Откуда | Справка |
|---|---|---|
| Пользователь, оплата, гео как мост | `@shared/api/platform` (`identityBridge`, `paymentBridge`, `geoBridge`) — на телефоне в песочнице SDK, в симуляторе моки | ниже |
| Вход и выход, «Поделиться», настройки | `platformSdk` из `@shared/api/platform` | ниже |
| Камера, файлы, контакты, гео, микрофон, сеть, буфер, хранилище | `device` из `@shared/api/device` — настоящие API, без моков | `device.md` |

**Где что работает** — `bridges.md` рядом: телефонные API проверены на iPhone в BCC KZ, SDK платформы — в приложении-песочнице bcc sandbox. Прочитай его, прежде чем обещать фичу. Живая витрина с кодом и кнопкой «Попробовать» — раздел «Инструменты» в приложении (`tools/catalog.ts`).

## Чего нет в BCC KZ и что делать вместо

| Нет | Вместо |
|---|---|
| Биометрия | Подтверждение на экране; оплата и так подтверждается шторкой |
| Распознавание и синтез речи на телефоне | `device.record()` → `device.upload()` → Whisper/Gemini на бэкенде; озвучка — mp3 с бэкенда через `device.play()` |
| OCR | `device.pickPhoto()` → `device.upload()` → модель с vision на бэкенде |
| Адрес по координатам (геокодинг, `getLocation type: 1`) | Координаты `device.location()` → бэкенд |
| Карта (`openLocation`, `chooseLocation` — белый экран или вечная загрузка) | Список мест с расстоянием, адрес текстом |
| Внешний браузер (`link.open` в песочнице отвечает успехом, но ничего не открывает) | Адрес текстом с кнопкой «Скопировать» (`device.copy`) или «Поделиться» |
| Пуши | Результат на экране; «Поделиться» ссылкой |
| QR-картинка нативно (`generateImageFromCode`) | JS-генератор QR в `<canvas>` |
| `my.showSharePanel` | `platformSdk.share()` |
| `getAuthCode`, `getPhoneNumber` (нужна mPaaS-авторизация) | `identityBridge.getIdentity()` |

Моки `notificationsBridge`, `filesBridge`, `actionsBridge` лежат в коде на будущее и только пишут в лог — **не используй их**. Файлы, звонок и ссылки — через `device` и `platformSdk`.

## Мосты супераппа

```ts
import { identityBridge, paymentBridge, geoBridge } from '@shared/api/platform';
```

| Мост | Сигнатура | Результат |
|---|---|---|
| `identityBridge` | `getIdentity(): Promise<IPlatformIdentity>` | `{ bankUserId, phoneNumber: '77000000000', firstName, lastName, email? }` |
| `paymentBridge` | `holdAmount({ orderId: number, totalAmount: number, description?: string }): Promise<PaymentHold>` | `{ status: 'held', holdId? }` / `{ status: 'declined', reason }` / `{ status: 'cancelled' }` / `{ status: 'timeout' }` |
| `geoBridge` | `getLocation(): Promise<GeoResult>`, `openSettings()` | `{ status: 'granted', latitude, longitude }` / `{ status: 'denied' }` / `{ status: 'unavailable' }` |

**Откуда данные.** На телефоне в приложении-песочнице bcc sandbox `identityBridge` входит через SDK и отдаёт тестового пользователя песочницы, `paymentBridge` открывает шторку оплаты песочницы (деньги не списываются). В симуляторе BCCGalaxy SDK нет — оба отдают мок с тем же тестовым пользователем, оплата — исход `held`. Экраны об этом не знают. Настоящих клиентов банка и настоящих списаний в хакатоне нет.

Порядок оплаты: сначала создаётся заказ (`orderId`), потом холд на него. **Обрабатывай все статусы**, не только успех:

```ts
const hold = await paymentBridge.holdAmount({ orderId, totalAmount: 2500, description: 'Кофе' });
switch (hold.status) {
  case 'held': my.redirectTo({ url: `/cases/t1-food/pages/done/index?id=${orderId}` }); break;
  case 'declined': this.setData({ error: hold.reason }); break;
  case 'cancelled': break;                                   // пользователь передумал — остаёмся на экране
  case 'timeout': this.setData({ error: 'Банк не ответил. Попробуйте ещё раз' }); break;
}
```

В песочнице «Оплатить» даёт `held` (`holdId` — `SANDBOX-…`), «Отмена» — `cancelled`. Чтобы проверить `declined` и `timeout`, переключите сценарий оплаты на экране «Мосты платформы» (трек 3): любой сценарий, кроме `sdk`, — мок с этим исходом. По умолчанию — `sdk` (`DEFAULTS` в `src/shared/api/platform/bridgeScenarios.ts`).

Гео: мост `geoBridge` — мок с координатами Алматы. Настоящие координаты телефона — `device.location()`.

## SDK платформы (`platformSdk`)

`src/shared/api/platform/sdk.ts` — обёртка над `bcc-sandbox-sdk` 1.0.0 (пакет лежит в `libs/`). Документация SDK — `node_modules/bcc-sandbox-sdk/README.md`, точные типы — `node_modules/bcc-sandbox-sdk/dist/index.d.ts`.

```ts
import { platformSdk, getSdk, hasSdk } from '@shared/api/platform';
```

| Метод | Результат | Грабли |
|---|---|---|
| `platformSdk.signIn()` | `void` | В песочнице отвечает сразу, шторки нет. Таймаут 60 с |
| `platformSdk.user()` | `{ id, firstName, lastName, phone, email? }` | Входит, если ещё не вошёл. Обычно хватает `identityBridge` |
| `platformSdk.signOut()` | `void` | Стирает сессию песочницы |
| `platformSdk.share({ title?, content, url })` | `{ shared: boolean; channel?: string }` | `content` **и** `url` обязательны. Закрыли шит, ничего не отправив, — `{ shared: false }`, не исключение |
| `platformSdk.openSettings()` | `void` | **Только iOS**: на Android — исключение «Системные настройки из мини-приложения открываются только на iOS». Ловите его и показывайте текст «Разрешите доступ в настройках телефона» |

- SDK инициализируется один раз при первом вызове (`getSdk()`). В симуляторе BCCGalaxy SDK не отвечает — через 5 с отказ «SDK платформы не ответил», и он запоминается до перезапуска. `await hasSdk()` — `true` на телефоне в песочнице, `false` в симуляторе.
- Ошибки `platformSdk` — обычные `Error` с понятным `message`; код ответа SDK — в `err.code`. Если зовёте SDK напрямую (`const bcc = await getSdk()`), помните: он отклоняет промисы **объектом** `{ success: false, error, errorMessage }`, а не `Error` — пропустите через `sdkError(e)` из `@shared/api/platform`.
- Не зовите `bcc.link.open` — в песочнице он ничего не открывает (см. выше). Для камеры, файлов, звонка и гео берите `device`, а не `bcc.files` / `bcc.phone` / `bcc.geolocation`: `device` проверен на телефоне, они — нет.

## Нужен новый мост или метод телефона

- Метод телефона — по `device.md`, раздел «Нужен метод, которого нет».
- Новый мост супераппа: интерфейс в `types.ts` → папка с `mockAdapter.ts` + `index.ts` → экспорт из `platform/index.ts` → только потом экран.
- Добавил возможность — допиши её в `tools/catalog.ts` и `tools/runners.ts`, чтобы команда её увидела.

## Частые ошибки

- `my.scan` / `my.datePicker` напрямую → на iOS отмена не вызывает ни `success`, ни `fail`, экран ждёт вечно. В `device` стоит таймаут — не обходи его.
- Ответ сервера не 2xx → в BCC KZ это `fail` с `error: 19`, тело — в `err.data`. Как это выглядит через MTK — скилл `bcc-state`, раздел «Ошибки запроса».
- Ключ OpenAI/Gemini в коде мини-приложения → его достанут из пакета. Только на бэкенде.
- Больше симптомов — скилл `bcc-troubleshooting`.
