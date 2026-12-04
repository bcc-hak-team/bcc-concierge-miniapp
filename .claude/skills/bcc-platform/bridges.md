# Бриджи: что работает в BCC KZ и в песочнице

Проверка 2026-12-01: iPhone, iOS 27.2.1, BCC KZ 4.45.0, базовая библиотека `my.SDKVersion` 2.8.9, тестовая мини-программа хакатона, отладочные версии 1.0.0.9–1.0.0.10. Все 30 инструментов раздела «Инструменты» перепроверены на телефоне в версии 1.0.0.13.

Признак «не реализовано»: вызов сразу отвечает `{ error: 1, errorMessage: "API 不存在" }`. Метод при этом может быть в `my` (в JS объявлен 391 метод) и даже `my.canIUse` может вернуть `true` — верить можно только настоящему вызову.

Android не проверялся.

## Сеть и бэкенд

| Что | Итог | Заметки |
|---|---|---|
| `my.request` на внешние домены | ✅ | Ответили сами OpenAI, DeepSeek, Gemini, Anthropic (401/403 без ключа), OpenRouter, Railway, httpbin, bcc.kz — 200. Белого списка доменов в отладочной версии нет; в релизной сборке не проверено |
| `my.request` по HTTP (не HTTPS) | ✅ | httpbin по `http://` ответил 200 |
| POST JSON + `Authorization` | ✅ | Заголовки доходят |
| Ответ не 2xx | ⚠️ | Приходит в `fail` с `error: 19` («http status error»), тело — в `err.data` |
| `my.downloadFile` | ✅ | Путь вида `https://resource/<hash>.image` |
| `my.uploadFile` | ✅ | Фото и аудио доходят до сервера multipart |
| WebSocket `my.connectSocket({ multiple: true })` | ✅ | SocketTask, эхо за ~1.2 с. Без `multiple` занимает общий сокет приложения. В `onMessage` данные лежат в `msg.data.data` |
| Поток ответа LLM | — | `my.request` отдаёт ответ целиком; для потока — WebSocket |

## Устройство

| Что | Итог | Заметки |
|---|---|---|
| `chooseImage` (камера, галерея) | ✅ | |
| `chooseVideo` | ✅ | Отмена → `error 11` |
| `scan` | ✅ | Сканер открывается. Отмена на iOS **не вызывает ни success, ни fail** — промис без таймаута повиснет |
| `chooseFileFromDisk` | ✅ | Выбор PDF из «Файлов» |
| `openDocument` | ✅ | Открыл скачанный PDF |
| `getImageInfo`, `compressImage` | ✅ | |
| `getFileSystemManager` | ✅ | Запись и чтение в `USER_DATA_PATH` |
| Хранилище | ✅ | Лимит 10 МБ |
| `getRecorderManager` (микрофон) | ✅ | Запись aac, файл грузится `uploadFile` — распознавание речи на своём бэкенде |
| `createInnerAudioContext` | ✅ | mp3 по URL проигрывается до конца |
| `previewImage` | ✅ | Полноэкранный просмотр по URL |
| `openLocation` | ❌ | Вызов «успешен», но экран — пустая белая карта. Встроенная карта mPaaS (как и в `chooseLocation`), по-видимому, рассчитана на Китай и Казахстан не грузит. Карта для KZ — `bcc.map` из SDK (не проверялась) или своя на бэкенде/картинкой |
| `getSetting` | ❌ | Не отвечает |
| `getLocation` `type: 0` | ✅ | Координаты за 20 мс |
| `getLocation` `type: 1` (с адресом) | ❌ | `error 12`, LBS «Network exception» — адрес получать на бэкенде |
| `chooseLocation` | ❌ | Экран открывается, но карта бесконечно грузится; колбэка нет |
| `choosePhoneContact` | ✅ | Имя и номер |
| `makePhoneCall` | ✅ | |
| `setClipboard`, `getClipboard` | ✅ | |
| `getNetworkType`, `getBatteryInfo`, `getScreenBrightness`, `setKeepScreenOn`, `getSystemInfoSync` | ✅ | |
| `showActionSheet` | ✅ | |
| `datePicker` | ✅ | Открывается. Отмена не вызывает колбэк — нужен таймаут |
| `showSharePanel` | ❌ без доработки | Предупреждение «App.onShareAppMessage 无有效返回»: нужен `onShareAppMessage` на странице; кандидат — `bcc.share.open()` из SDK |
| Вибрация `vibrateShort`, `vibrateLong`, `vibrate` | ✅ | Ощущается |

## Нет в BCC KZ 4.45.0

`reGeoCode`, `getDeviceID`, `getAuthStatus`, `getAuthCode`, `isSpeechRecognizeAvailable` (распознавание речи), `textToSpeech`, `generateImageFromCode` (QR-картинка на телефоне; QR в консоли mPaaS генерирует сервер, это другое — в мини-приложении QR рисуется JS-библиотекой в canvas), `ocr`; совсем отсутствуют в `my`: биометрия (`startLocalBioAuth`, Soter), `chooseContact`, `getServerTime`, `startDeviceMotionListening`, `getBackgroundAudioManager`, `showAuthGuide`.

Нестандартные бриджи через `my.call`, которые встречаются в примерах для других супераппов, здесь не отвечают: `hapticVibrate`, `showLoadingView`/`closeLoadingView`, `toggleScroll`, `selectFile`, `previewFile`, `openWebView`, `getAppVersion`, `getUserInfo`. Работает `getStartupParams`.

`getPhoneNumber` есть, но требует параметров mPaaS-авторизации (`error 2`).

## Платформа (SDK `bcc-sandbox-sdk` 1.0.0, лицензия MIT)

SDK песочницы: тот же API `bcc.*`, что у боевого SDK BCC, но без банковских серверов. Проверять — на телефоне в приложении-песочнице **bcc sandbox**. В симуляторе BCCGalaxy SDK не инициализируется, и мосты берут моки.

Проверка 2026-12-03: iPhone, iOS 27.2.1, приложение bcc sandbox 1.0.0, тестовая мини-программа хакатона, отладочные версии 1.0.0.3–1.0.0.6. Вызовы шли из стартера (`platformSdk`, мосты, раздел «Инструменты»).

| Что | Итог | Заметки |
|---|---|---|
| `core.initialize` | ✅ | `miniAppId` — из `my.getAppIdSync()` |
| `auth.authorize()` | ✅ | Отвечает сразу, без видимой шторки: песочница подтверждает вход сама. Токен — `sandbox-mock-access-token`; SDK хранит сессию, повторный вызов отвечает сразу |
| `auth.getUserInfo()`, `auth.getClientProfile()` | ✅ | Всегда один тестовый пользователь: `sandbox-user-001`, Test User, телефон `+77000000000`, `test.user@example.com` |
| `auth.logout()` | ✅ | Стирает сессию; следующий вход — снова сразу |
| `payment.pay` | ✅ | Настоящая шторка оплаты песочницы. «Оплатить» → `{ success: true, paymentId: 'SANDBOX-…', paymentStatus: 'SUCCESS' }`; «Отмена» → отказ `{ success: false, paymentStatus: 'CANCELED', errorMessage: 'Payment cancelled by user' }`. Деньги не списываются |
| `share.open({ title, content, url })` | ✅ | Системный шит «Поделиться». Закрыли, ничего не отправив, — отказ с `error: 11` |
| `settings.open()` | ✅ | Настройки приложения в iOS. Только iOS: на Android SDK отклоняет вызов |
| `link.open({ url })` | ❌ | Песочница отвечает `success: true` на любое событие SDK, но браузер не открывает. В стартере не используется: адрес — текстом с кнопкой «Скопировать» или через «Поделиться» |
| `files.*`, `phone.makeCall`, `geolocation.*`, `theme.*`, `map.*` | не проверялись в песочнице | Для телефона есть проверенный `device` (`device.md`) — берите его |

**Отказы SDK — не `Error`.** Промис отклоняется объектом ответа: `{ success: false, error, errorMessage }`. `String(e)` даёт «[object Object]». `platformSdk` переводит такие ответы в `Error` (`sdkError`), код лежит в `err.code`.
