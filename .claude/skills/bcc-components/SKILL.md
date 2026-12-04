---
name: bcc-components
description: Use when building or changing any screen of this BCC mini-app — choosing a design-system component, its import path, props and events, loading/empty/error states, modal, bottom sheet, snackbar, lists and forms, light/dark theme and color tokens, icons. Covers @bcc/bcc-design-miniapp.
---

# Компоненты дизайн-системы BCC

Экраны собираются ТОЛЬКО из компонентов `@bcc/bcc-design-miniapp`. Своя вёрстка — для раскладки и мелочей, цвета — только токенами.

## Где правда

- Документация каждого компонента: `node_modules/@bcc/bcc-design-miniapp/src/<путь>/index.md` — импорт, пропсы, события, примеры, best/worst practices. **Прочитай index.md перед использованием компонента**, не угадывай пропсы.
- Список всех компонентов с путями — `catalog.md` рядом с этим файлом.
- Код библиотеки защищён (обфусцирован) — читать и править его бессмысленно. Если компонент ведёт себя не так, как в index.md, — обходи в своём коде и помечай комментарием `// обход: …`.

## Подключение

В `index.json` страницы:

```json
{
  "usingComponents": {
    "page-layout": "@bcc/bcc-design-miniapp/src/page/page-layout/index",
    "button-accent": "@bcc/bcc-design-miniapp/src/base/button-2-0/variants/accent/index"
  }
}
```

Регистрируй только то, что реально используешь в разметке.

## Каркас экрана

```xml
<page-layout title="Заголовок" actionsIsland="{{true}}">
  <block slot-scope="layoutProps">
    <flex direction="column" gap="16px" width="100%" wrap="{{false}}" style="padding-bottom: 96px;">
      …контент…
    </flex>
  </block>
  <view slot="actions">
    <button-accent size="600" fill="{{true}}" onTap="onSubmit">Продолжить</button-accent>
  </view>
</page-layout>
```

```ts
import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';

BccPage({
  data: {},
  onSubmit() {}
});
```

- Корень любого экрана — `page-layout`: он ставит класс темы, верхний бар с «назад», отступы под вырезы.
- Страницы — через `BccPage`, не голый `Page` (обёртка снимает подписки на тему при выходе).
- Кнопки внизу — в слот `actions`. Layout не резервирует под них место: контенту нужен `padding-bottom` (одна кнопка 48px на острове — 96px).

## Темы и токены

- Светлая/тёмная тема работают сами: `app.js` подключает `themePluginV2`, `page-layout` перекрашивает экран. Переключить — `toggleTheme()` из `@shared/api/theme`.
- В своих `.less` — только `var(--b-color-…)`, никаких hex. Частые токены:
  - фон экрана `--b-color-object-bg-neutral-weak-50`, карточки `--b-color-object-bg-neutral-weak-0`;
  - текст `--b-color-text-neutral-strong-900` (основной), `-700` (вторичный);
  - бренд `--b-color-object-bg-brand-weak-100` (мягкая заливка).
- Текст на бренд-фоне (`--b-color-object-bg-brand-strong-500`) — `--b-color-text-ultimate-white`: он белый в обеих темах. `text-inverse-strong-0` в тёмной теме становится тёмным.
- Проверяй экран в обеих темах.

## Состояния экрана и диалоги

У каждого экрана с данными четыре состояния: загрузка, данные, пусто, ошибка. Готовые экраны — `tools/examples/` (в приложении: главная → «Готовые экраны»). Начинайте новый экран с копии подходящего:

| Пример | Что в нём из ДС |
|---|---|
| `cart` + `basket` | стор MTK на два экрана; `bottom-sheet` товара через ref; `input-amount` со степперами (`isQuantity`, `onInc`/`onDec`); `badge`; `segment-control`; `input-text` с `rightIcon` и подписью-ошибкой; `info-field` итога; `modal` оплаты; `widget-empty` |
| `booking` | `date-picker` в шторке (`fullscreen=false`, `closeAfterSelect`, `minDate`/`maxDate`); `chip-group` с disabled-слотами; `segment-control`; `radiogroup`; `switch`; итог в `modal` со своим содержимым в слоте (вторая шторка рядом с календарём не работает) |
| `loan` | `input-slider` с `measureUnit`; `switch`; `info-field size="900"`; `notice`; `bottom-sheet` с `snapPoint`, `drag`, `scrollable` и `slot="topbar"`; `button-neutral` |
| `form` | `stepper-3-0`; `input-text`/`input-phone`/`input-id`/`input-date` с `error` и `captionList`; `select` с поиском; `radiogroup`; `checkbox` с ошибкой; проверка по шагам; черновик |
| `catalog` | `input-search`; `filter-group` с `filter` всех трёх типов; одна `bottom-sheet` с переключаемым содержимым: `radiogroup` сортировки и `input-slider` с кнопкой в `slot="fab"`; `widget-empty type="nothing-found"` со сбросом |
| `states` | загрузка / пусто / ошибка с «Повторить» для запроса MTK |
| `pay-confirm` | `modal` по шагам, `overlay-loader`, `snackbar`, «Поделиться чеком» |
| `nearby` | `cell-location`, сортировка по расстоянию вместо карты |

Что брать:

| Нужно | Компонент | Как управлять |
|---|---|---|
| Загрузка внутри блока или кнопки | `spinner` (`base/spinner`) | `a:if` |
| Загрузка поверх всего экрана (оплата, отправка) | `overlay-loader` (`widgets/overlay-loader`) | `a:if`; `withProgress="{{false}}"` — только спиннер |
| Пусто / ничего не найдено / ошибка загрузки | `widget-empty` (`widgets/widget-empty`) | `type`: `'no-data' \| 'nothing-found' \| 'error'`, `title`, `description`, `showButton`, `actionButtonLabel`, `onButtonTap` |
| Предупреждение в потоке экрана | `notice` (`base/notice`) | `type`: `'neutral' \| 'success' \| 'warning' \| 'error'`, `title`, `description`, `actionText`/`onAction`, `showClose` |
| Короткое «Готово» / «Нет сети» | `snackbar` (`base/snackbar`) | один `<snackbar />` в корне страницы, после `</page-layout>`; в коде `this.$page.snackbar.showSuccess('…')` / `showWarning('…')`. Из стора или сервиса — `import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global'` |
| Подтверждение действия, итог операции | `modal` (`dialogs/modal`) | декларативно: `isOpen`, `onClose` (обязателен), `status`, `title`, `description`, `primaryAction` (`{ title }`) + `onPrimaryAction` |
| Выбор, форма, детали снизу | `bottom-sheet` (`dialogs/bottom-sheet-4-0`) | **только через ref**: пропа `isOpen` нет |

Шторка через ref:

```xml
<bottom-sheet ref="setSheetRef" height="{{320}}" closeOnBlur="{{true}}" onClose="onSheetClose">
  …содержимое…
</bottom-sheet>
```

```ts
BccPage({
  sheet: null as null | { open(): Promise<void>; close(): Promise<void> },
  setSheetRef(ref) { this.sheet = ref; },
  onOpenSheet() { if (this.sheet) this.sheet.open(); },
  onSheetClose() {}
});
```

`index.md` шторки пишет `this.bs.open?.()` — в `.ts` можно, в `.js` нет (см. грабли). У `modal` и `snackbar` полные таблицы пропсов — в их `index.md`.

## Картинки

Для фото и иллюстраций в дизайн-системе компонента нет — берите стандартный `<image>`. Круглое фото профиля или инициалы — `base/avatar`, иконки — `base/svg`. Готовые примеры с кодом — «Инструменты» → «Картинки» (`tools/catalog.ts`), файлы — `assets/examples/`.

- **Из проекта:** `<image src="/assets/examples/product.jpg" mode="aspectFill" />` — путь от корня приложения. Весь проект — один пакет с лимитом 4 МБ: кладите только маленькие файлы (до ~50 КБ), картинки кейса — в его папку.
- **По ссылке:** `src="{{url}}"` и `onError` → подставить `/assets/examples/placeholder.png`, иначе на месте битой ссылки пусто.
- **Фото пользователя:** путь из `device.pickPhoto()` (`https://resource/…`) сразу годится в `src` и в `device.upload`.
- Размер задавайте в `.less` (`width: 100%; height: 200px`), скругление — `border-radius`, фон до загрузки — токеном `var(--b-color-object-bg-neutral-weak-100)`.

## Грабли (проверено)

- `page-layout` с `caption` не сдвигает контент вниз — подпись наезжает на первый блок. Пиши подзаголовок в контенте (`<title caption="…">`), а не в `caption` у layout.
- **`title` и `card` внутри `<view a:for>` — белый экран на телефоне.** Страница целиком не рисуется, ошибок нет ни в консоли, ни при сборке. Повторяйте `<block a:for>`, а `title` с `card` кладите в обычный `view` внутри него (пример — `tools/pages/index`). Проверено на телефоне в bcc sandbox, 2026-12-03.
- **Одна `bottom-sheet` на страницу.** `bottom-sheet-4-0` работает на нативном `page-container`; вторая шторка на той же странице открывается пустой. Сюда же считаются шторки внутри `date-picker` и `select`. Нужно несколько панелей — одна шторка с переключаемым содержимым (`sheetMode`, пример — `tools/examples/catalog`), итог рядом с календарём — в `modal` со своим содержимым в слоте (пример — `tools/examples/booking`).
- `page-layout` уже даёт контенту поля 16px слева и справа (`padding: 0 16px 16px`). Своих боковых отступов на блоки не добавляйте — получится 32px.
- `modal`, `overlay-loader`, `snackbar` кладите **после** `</page-layout>`, в корень страницы. Внутри `page-layout`, но вне слотов (`slot-scope`-блок и `slot="actions"`), они молча не рисуются. Пример — `tools/examples/pay-confirm`.
- `modal`: `status` читается один раз, при создании. Одно окно на «подтвердить → успех → ошибка» с меняющимся `status` не работает — по `<modal>` на шаг, открывать через `isOpen="{{step === 'paid'}}"` (пример — `tools/examples/pay-confirm`). `onClose` должен ставить флаг в `false`, а не переключать его.
- `card` по умолчанию `height="100%"`; для карточки по контенту — `height="auto"`.
- `data-*` на компонентах приходят в обработчик как `e.currentTarget.dataset.*` (camelCase). У `chip` dataset свой: текст — в `dataset.name`. У `checkbox` — `name` → `dataset.name`.
- Сетка отступов — 16px. Списки (`cell-*`) клади в `<card size="s">`: у строк нет своих боковых отступов, а `title` отступает на 16px сам. Не обнуляй padding у `card`, иначе иконки и суммы прилипнут к краю. Внутри карточки вместо `title` (даст двойной отступ) — `typography`.
- `card type="secondary"` того же цвета, что фон `page-layout`, — на странице он невидим. Для блока на фоне страницы бери обычную `card`, для подложки кода — свой `view` с `--b-color-object-bg-neutral-weak-100`.
- В строках-ссылках бери `logoPlaceholderIcon` (иконка в круглой рамке), `leftIcon` — голый глиф.
- `typography type="heading"`: размер — номер уровня `1`–`6` (`4` = 24px, `5` = 20px, `6` = 18px). `size="24"` не существует и молча даёт 16px, хотя так написано в index.md. У `text` — `18`/`16`/`14`, у `caption` — `12`/`10`/`8`.
- `a:key="*this"` — только для списков строк и чисел. Список объектов — `a:key="id"` (дай элементам id): с `*this` на объектах экран падает при добавлении элемента.
- `input-amount`/`input-text` зовут `onInput` со значением (число/строка), не с событием.
- `segment-control`: `items: [{ id, label }]`, `selectedId`, `onChange(id)`.
- `switch.onChange` — без аргументов, новое значение считай сам.
- В `.js` и `.sjs` нельзя `?.` и `??` (старый парсер IDE). В `.ts` можно.
- Иконки — имя из шрифта иконок (`card`, `chat`, `settings`, `shield`, `receipt-1`, `right-1`, `up-1`, `repeat`, `location`, `contacts`, `gps`, `megaphone`, `website`, `qr`, `wallet`…). Полный список: `node_modules/@bcc/bcc-design-miniapp/src/styles/icons/codes.less`.
