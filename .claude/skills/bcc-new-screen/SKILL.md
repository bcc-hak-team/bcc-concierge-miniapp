---
name: bcc-new-screen
description: Use when adding a new screen, a new case or a new flow to this BCC mini-app — where files go, the package size limit, app.json, the track showcase entry (tracks.ts), navigation and page parameters, imports between packages.
---

# Новый экран или кейс

## Где что лежит

Все экраны — в одном списке `pages` в `app.json`, сабпакетов (`subPackages`) в стартере нет. Путь в `pages` — от корня проекта, без `.axml`.

- страницы команды — `pages/` (своя главная — `pages/index/index`);
- витрина стартера — `demo/home`, `demo/track`; кейсы — `cases/<трек>-<имя>/pages/<экран>/`; инструменты и готовые экраны — `tools/`;
- общий код — `src/shared`, код одного кейса — внутри его папки.

Лимит пакета платформы — 4 МБ на всё приложение (сейчас стартер — около 2,3 МБ в сжатом виде, большая часть — шрифты и ДС). Картинки сжимайте, крупные библиотеки не тащите.

## Своя главная страница

Сразу после распаковки приложение открывает витрину стартера (`demo/home/index`) — она первая в `pages` в `app.json`. Главная команды — своя страница:

1. Папка `pages/index/` с `index.axml`, `index.ts`, `index.json` (каркас — скилл `bcc-components`, «Каркас экрана»).
2. В `app.json` строка `"pages/index/index"` — **первой** в массиве `pages`: первая страница и есть стартовая.
3. Витрину оставьте второй строкой (`"demo/home/index"`, `"demo/track/index"`) — на неё можно перейти `my.navigateTo({ url: '/demo/home/index' })` или открыть в BCCGalaxy через свой режим компиляции.

## Новый кейс

1. Папка `cases/<трек>-<имя>/pages/<экран>/` с четырьмя файлами: `index.axml`, `index.ts`, `index.json`, `index.less` (`.less` можно не создавать, если своих стилей нет).
2. Экраны — строками в `pages` в `app.json`:

   ```json
   "cases/t1-taxi/pages/order/index",
   "cases/t1-taxi/pages/done/index"
   ```

3. Строка кейса на витрине — `demo/home/tracks.ts`, в нужный трек (новый трек — новый объект с `id`, `name`, `icon`, `title`, `caption`): `title`, `description`, `icon`, `path: '/cases/t1-taxi/pages/order/index'`.
4. Разметка и логика — по скиллу `bcc-components` (каркас `page-layout` + `BccPage`).

## Начать с готового экрана

В `tools/examples/` лежат готовые экраны целиком (в приложении — главная → «Готовые экраны»): `cart`/`basket` (корзина на двух экранах), `booking` (бронь с календарём), `loan` (калькулятор с графиком), `form` (анкета в три шага), `catalog` (поиск и фильтры), `states` (загрузка, пусто, ошибка), `pay-confirm` (подтверждение оплаты), `nearby` (места рядом). Что в каждом из компонентов ДС — таблица в скилле `bcc-components`. Скопируйте папку в `cases/<кейс>/pages/<экран>/`, допишите страницу в `app.json` и поменяйте данные. Импорты в них — только `@shared/...` и `@bcc/...`, так что копия собирается без правок.

## Новый экран в существующем кейсе

Папка в `cases/<кейс>/pages/<экран>/` + строка `"cases/<кейс>/pages/<экран>/index"` в `pages` в `app.json`. Переход: `my.navigateTo({ url: '/cases/<кейс>/pages/<экран>/index?id=42' })`, параметры — в `onLoad(query)`.

## Импорты

- `@shared/...` → `src/shared/...` (алиас из `mini.project.json` и `tsconfig.json`).
- Компоненты ДС — только через `usingComponents`.

## Грабли

- Код, нужный двум кейсам, — в `src/shared`, а не импортом из папки другого кейса: так кейс можно удалить, ничего не сломав.
- Страница есть в папке, но нет в `pages` в `app.json` → переход не срабатывает, смотрите ошибку в консоли BCCGalaxy (или `fail` у `navigateTo`). Путь в `app.json` — без `/` в начале, путь в `navigateTo` — от корня приложения с `/` в начале.
- Картинки сжимайте (до ~50 КБ): весь проект — один пакет с лимитом 4 МБ.
- `navigateTo` кладёт экран в стек (кнопка «назад» вернёт), `redirectTo` — заменяет текущий (экран результата оплаты, чтобы «назад» не вёл обратно в оплату).
- Параметры в URL — строки: `onLoad(query)` получит `query.id === '42'`, не число. Кириллицу и пробелы — через `encodeURIComponent`.
- В `index.json` регистрируйте только компоненты, которые есть в разметке; опечатка в пути `usingComponents` → белый экран, ошибка в консоли BCCGalaxy.
- Больше симптомов — скилл `bcc-troubleshooting`.

## Проверка

- `npm run typecheck` — без ошибок (запускает агент).
- Запуск в BCCGalaxy делает человек: дай ему пошаговую инструкцию — какой кейс открыть, что нажать, что должно получиться, в светлой и тёмной теме; шаблон — скилл `bcc-troubleshooting`, «Как агенту проверять запуск». Не пиши «проверено», пока человек не подтвердил.
