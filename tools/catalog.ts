// Каталог инструментов: что из платформы, AI и телефона можно использовать в
// решении и зачем это бизнесу. Компоненты дизайн-системы — отдельно, в скилле
// bcc-components (каталог .claude/skills/bcc-components/catalog.md).
//
// Здесь только то, что проверено на телефоне в BCC KZ (docs в скилле
// bcc-platform). Чего нет — биометрии, распознавания и синтеза речи на
// телефоне, OCR, геокодинга, выбора места на карте — в каталог не попадает:
// это делается на бэкенде команды.
//
// Добавили свой инструмент — допишите его сюда и раннер в runners.ts.

export interface Tool {
  id: string;
  title: string;
  /** Одна строка в списке. */
  short: string;
  icon: string;
  /** Где работает: мок в песочнице, телефон, SDK платформы или ваш бэкенд. */
  mode: 'mock' | 'device' | 'sdk' | 'backend';
  /** Какие бизнес-задачи закрывают. */
  useCases: string[];
  /** Как вызвать — короткий фрагмент кода. */
  code: string;
  /** Где лежит реализация. */
  source: string;
  /** Подпись кнопки «попробовать»; нет — инструмент без демо. */
  tryLabel?: string;
  /** Готовый экран-пример: кнопка открывает его вместо раннера. */
  demo?: string;
}

export interface ToolGroup {
  id: string;
  title: string;
  caption: string;
  tools: Tool[];
}

const DEVICE = 'src/shared/api/device';
const SDK = 'src/shared/api/platform/sdk.ts  ·  bcc-sandbox-sdk';

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'platform',
    title: 'Платформа супераппа',
    caption: 'Клиент, оплата, «Поделиться» и настройки — SDK песочницы, только на телефоне в приложении bcc sandbox. В симуляторе клиент и оплата — моки; исход оплаты переключается на экране «Мосты платформы»',
    tools: [
      {
        id: 'payment',
        title: 'Платёжная шторка',
        short: 'Оплата заказа с карты клиента',
        icon: 'card',
        mode: 'sdk',
        useCases: ['Оплата заказа в кафе, такси, на маркетплейсе', 'Предоплата брони или депозит', 'Оплата счёта, разделённого с друзьями'],
        code: "const res = await paymentBridge.holdAmount({\n  orderId: 42,\n  totalAmount: 3500,\n  description: 'Кофейня «Зерно»'\n});\n// res.status: held | declined | cancelled | timeout",
        source: 'src/shared/api/platform/payment',
        tryLabel: 'Оплатить 3 500 ₸'
      },
      {
        id: 'identity',
        title: 'Профиль клиента',
        short: 'Имя, телефон и id без регистрации',
        icon: 'contacts',
        mode: 'sdk',
        useCases: ['Вход без SMS и паролей — клиент уже в банке', 'Привязать заказ или бонусы к клиенту', 'Предзаполнить контакт в форме'],
        code: 'const me = await identityBridge.getIdentity();\n// me.firstName, me.lastName, me.phoneNumber, me.bankUserId',
        source: 'src/shared/api/platform/identity',
        tryLabel: 'Получить профиль'
      },
      {
        id: 'share',
        title: 'Поделиться',
        short: 'Ссылка в Telegram, WhatsApp, SMS',
        icon: 'share',
        mode: 'sdk',
        useCases: ['Отправить другу ссылку на его долю в счёте', 'Пригласить в общий сбор или подарок', 'Поделиться чеком или промокодом'],
        code: "const res = await platformSdk.share({\n  title: 'Счёт в «Зерне»',\n  content: 'Твоя доля — 2 400 ₸',\n  url: 'https://your-api.example.com/bill/42'\n});\n// res.shared, res.channel",
        source: SDK,
        tryLabel: 'Поделиться ссылкой'
      },
      {
        id: 'settings',
        title: 'Настройки доступа',
        short: 'Камера, гео, микрофон',
        icon: 'settings',
        mode: 'sdk',
        useCases: ['Клиент запретил доступ к камере или гео — кнопка «Открыть настройки»'],
        code: 'await platformSdk.openSettings();',
        source: SDK,
        tryLabel: 'Открыть настройки'
      }
    ]
  },
  {
    id: 'ai',
    title: 'AI',
    caption: 'Модель за бэкендом команды: OpenAI, DeepSeek, Gemini, OpenRouter. Ключ никогда не лежит в мини-приложении',
    tools: [
      {
        id: 'ai',
        title: 'Ответ модели',
        short: 'Чат, разбор текста, подсказки',
        icon: 'chat',
        mode: 'backend',
        useCases: ['Ассистент по продукту или тарифам', 'Разобрать свободный текст в поля формы', 'Сводка по расходам, объяснение выписки'],
        code: "const answer = await ai.ask([\n  { role: 'user', content: 'Как перевести деньги?' }\n]);\nanswer.content;",
        source: 'src/shared/api/ai/askAi.ts (MTK + мок)  ·  прокси: server/ai-proxy',
        tryLabel: 'Спросить модель'
      },
      {
        id: 'voice',
        title: 'Голосовой ввод',
        short: 'Запись голоса → текст на бэкенде',
        icon: 'microphone',
        mode: 'backend',
        useCases: ['Голосовой запрос ассистенту', 'Надиктовать комментарий к заявке', 'Распознавания речи на телефоне нет — Whisper или Gemini на бэкенде'],
        code: "const rec = await device.record(5);\nconst text = await device.upload(\n  'https://your-api.example.com/speech',\n  rec.path,\n  { name: 'audio', fileType: 'audio' }\n);",
        source: DEVICE,
        tryLabel: 'Записать 3 секунды'
      },
      {
        id: 'sound',
        title: 'Звук и озвучка',
        short: 'Проиграть mp3 по ссылке',
        icon: 'megaphone',
        mode: 'device',
        useCases: ['Озвучить ответ ассистента: синтез речи на бэкенде (OpenAI TTS, Gemini), файл — по ссылке', 'Звук успешной оплаты или уведомления'],
        code: "const url = await getSpeechUrl(answer.content); // ваш бэкенд\nawait device.play(url);",
        source: DEVICE,
        tryLabel: 'Проиграть пример'
      },
      {
        id: 'stream',
        title: 'Ответ по кусочкам',
        short: 'WebSocket к своему бэкенду',
        icon: 'codeblock',
        mode: 'backend',
        useCases: ['Ответ модели появляется по словам, а не через 20 секунд', 'Статус заказа или очереди в реальном времени'],
        code: "const ws = device.openSocket('wss://your-api.example.com/chat', {\n  onOpen: () => ws.send(JSON.stringify({ q: 'Привет' })),\n  onMessage: (chunk) => this.setData({ text: this.data.text + chunk })\n});\n// ws.close()",
        source: DEVICE,
        tryLabel: 'Эхо через WebSocket'
      }
    ]
  },
  {
    id: 'media',
    title: 'Камера и файлы',
    caption: 'Фото, видео, документы и QR — на телефоне без моков',
    tools: [
      {
        id: 'scan',
        title: 'QR-сканер',
        short: 'Считать QR или штрихкод',
        icon: 'scanqrcode',
        mode: 'device',
        useCases: ['Оплата по QR на кассе', 'Чек-ин на мероприятие, столик в ресторане', 'Скан товара или купона'],
        code: "try {\n  const code = await device.scanQR();\n} catch (e) {\n  if (isCancelled(e)) return; // закрыл сканер\n}",
        source: DEVICE,
        tryLabel: 'Сканировать'
      },
      {
        id: 'photo',
        title: 'Камера и галерея',
        short: 'Фото чека, документа, товара',
        icon: 'cameraphoto',
        mode: 'device',
        useCases: ['Фото чека → разбор позиций моделью на бэкенде', 'Фото документа для заявки', 'Фото товара в объявлении'],
        code: "const path = await device.pickPhoto();\n// <image src=\"{{path}}\" />\nawait device.upload('https://your-api.example.com/receipt', path);",
        source: DEVICE,
        tryLabel: 'Выбрать фото'
      },
      {
        id: 'video',
        title: 'Видео',
        short: 'Снять или выбрать ролик',
        icon: 'cameravideo',
        mode: 'device',
        useCases: ['Видео повреждения для страхового случая', 'Обзор товара в объявлении'],
        code: "const path = await device.pickVideo();\nawait device.upload(url, path, { fileType: 'video' });",
        source: DEVICE,
        tryLabel: 'Выбрать видео'
      },
      {
        id: 'file',
        title: 'Документ с телефона',
        short: 'PDF, DOCX из «Файлов»',
        icon: 'document',
        mode: 'device',
        useCases: ['Приложить справку или договор к заявке', 'Загрузить выписку для разбора моделью'],
        code: "const file = await device.pickFile();\n// file.name, file.path\nawait device.upload(url, file.path, { name: 'document' });",
        source: DEVICE,
        tryLabel: 'Выбрать документ'
      },
      {
        id: 'document',
        title: 'Открыть PDF',
        short: 'Договор, чек, выписка',
        icon: 'documentpdf',
        mode: 'device',
        useCases: ['Показать договор перед подписанием', 'Квитанция после оплаты'],
        code: "await device.openDocument('https://your-api.example.com/receipt/42.pdf');",
        source: DEVICE,
        tryLabel: 'Открыть пример PDF'
      },
      {
        id: 'preview',
        title: 'Просмотр картинок',
        short: 'Галерея на весь экран',
        icon: 'image',
        mode: 'device',
        useCases: ['Фото товара или номера отеля', 'Сгенерированный моделью дизайн карты'],
        code: 'await device.previewImages([url1, url2], 0);',
        source: DEVICE,
        tryLabel: 'Показать картинку'
      }
    ]
  },
  {
    id: 'examples',
    title: 'Готовые экраны',
    caption: 'Экраны целиком на сложных компонентах ДС: шторки, календарь, слайдер, шаги, фильтры. Откройте, посмотрите, скопируйте папку из tools/examples',
    tools: [
      {
        id: 'cart',
        title: 'Корзина',
        short: 'Меню → шторка товара → корзина с промокодом',
        icon: 'cart',
        mode: 'backend',
        useCases: ["Заказ еды, магазин, предзаказ", "Корзина видна на двух экранах и переживает перезапуск"],
        code: "// Стор MTK на два экрана: cartStore.useSubscribe(...)\n// Товар → bottom-sheet через ref: this.sheet.open()\n<input-amount isQuantity suffix=\"шт\" onInc=\"onInc\" onDec=\"onDec\" />\ncartStore.actions.setQty({ productId, qty });\n// Корзина: segment-control доставки, промокод, info-field итога, modal оплаты",
        source: 'tools/examples/cart/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/cart/index'
      },
      {
        id: 'booking',
        title: 'Бронь столика',
        short: 'Календарь, время, гости, итог в шторке',
        icon: 'calendar',
        mode: 'device',
        useCases: ["Бронь столика, записи к врачу, тест-драйва", "Выбор даты и свободного слота"],
        code: "<date-picker fullscreen=\"{{false}}\" closeAfterSelect=\"{{true}}\" minDate=\"{{today}}\" onApplyDatePicker=\"onDate\" />\n// onDate({ inputValue }) → «ДД.ММ.ГГГГ»\n<chip-group options=\"{{slots}}\" onTap=\"onSlot\" />  // занятые — disabled\n<segment-control items=\"{{guests}}\" … /> <radiogroup … /> <switch … />",
        source: 'tools/examples/booking/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/booking/index'
      },
      {
        id: 'loan',
        title: 'Кредитный калькулятор',
        short: 'Слайдер суммы, срок, опции, график в шторке',
        icon: 'calendarmoney',
        mode: 'device',
        useCases: ["Кредит, рассрочка, депозит, накопления", "Платёж пересчитывается сразу при любом изменении"],
        code: "<input-slider value=\"{{amount}}\" min=\"{{100000}}\" max=\"{{5000000}}\" step=\"{{50000}}\" measureUnit=\"₸\" onInput=\"onAmount\" />\n// switch.onChange без аргументов: this.setData({ insurance: !this.data.insurance })\n<info-field label=\"Ежемесячный платёж\" title=\"{{paymentText}}\" currency=\"₸\" size=\"900\" />\n<bottom-sheet height=\"{{420}}\" snapPoint=\"{{680}}\" drag scrollable> график </bottom-sheet>",
        source: 'tools/examples/loan/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/loan/index'
      },
      {
        id: 'form',
        title: 'Анкета в три шага',
        short: 'Шаги, ИИН, дата рождения, город, согласие',
        icon: 'document',
        mode: 'device',
        useCases: ["Заявка на кредит, карту, страховку", "Проверка каждого шага, черновик не теряется"],
        code: "<stepper steps=\"{{steps}}\" />  // static / active / completed\n<input-id … /> <input-date … />   // отдают сырые цифры\n<select options=\"{{cities}}\" allowSearch closeAfterSelect onCloseSelect=\"onCity\" />\n<checkbox label=\"Согласен…\" checked=\"{{consent}}\" error=\"{{errors.consent}}\" onChange=\"onConsent\" />",
        source: 'tools/examples/form/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/form/index'
      },
      {
        id: 'catalog',
        title: 'Поиск и фильтры',
        short: 'Поиск, вкладки, сортировка, кэшбэк в шторке',
        icon: 'search',
        mode: 'backend',
        useCases: ["Каталог партнёров, товаров, услуг", "«Ничего не нашли» со сбросом фильтров"],
        code: "<input-search value=\"{{query}}\" onInput=\"onQuery\" />\n<filter-group>\n  <filter type=\"sort\" onTap=\"onOpenSort\" />\n  <filter type=\"default\" text=\"от 5%\" rightIcon=\"close\" isActive onRightIconTap=\"onClear\" />\n  <filter type=\"tab\" text=\"Еда\" isActive=\"{{category === 'food'}}\" />\n</filter-group>",
        source: 'tools/examples/catalog/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/catalog/index'
      },
      {
        id: 'states',
        title: 'Загрузка, пусто, ошибка',
        short: 'Экран с данными с бэкенда и все его состояния',
        icon: 'repeat',
        mode: 'backend',
        useCases: ['Любой список с бэкенда: заказы, товары, история', 'Нет сети или сервер упал — понятный текст и «Повторить», а не белый экран'],
        code: "this.setData({ status: 'loading' });\ntry {\n  const items = await getOrders.useQuery({});\n  this.setData({ status: 'ready', orders: items });\n} catch (e) {\n  this.setData({ status: 'error', error: errorText(e) });\n}\n// axml: spinner / widget-empty type=\"error\" / widget-empty type=\"no-data\" / список",
        source: 'tools/examples/states/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/states/index'
      },
      {
        id: 'pay-confirm',
        title: 'Подтверждение оплаты',
        short: '«Оплатить 1 500 ₸?» → оплата → чек',
        icon: 'wallet',
        mode: 'sdk',
        useCases: ['Любое списание: сначала явное «да» на экране', 'Итог оплаты и «Поделиться чеком»'],
        code: "// кнопка → modal «Оплатить N ₸?» (по modal на шаг: status читается один раз) → onPrimaryAction:\nconst hold = await paymentBridge.holdAmount({ orderId, totalAmount, description });\n// held → modal success + «Поделиться чеком»\n// cancelled → snackbar, declined/timeout → modal error + «Повторить»",
        source: 'tools/examples/pay-confirm/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/pay-confirm/index'
      },
      {
        id: 'nearby',
        title: 'Рядом со мной',
        short: 'Места по расстоянию вместо карты',
        icon: 'location',
        mode: 'device',
        useCases: ['Ближайшие кофейни, банкоматы, пункты выдачи', 'Карта в BCC KZ не работает — список с «350 м» её заменяет'],
        code: "const me = await device.location();\nconst sorted = places\n  .map((p) => ({ ...p, d: distanceM(me.latitude, me.longitude, p.lat, p.lon) }))\n  .sort((a, b) => a.d - b.d);\n// <cell-location locationName distance=\"350 м\" opened … />",
        source: 'tools/examples/nearby/',
        tryLabel: 'Открыть пример',
        demo: '/tools/examples/nearby/index'
      }
    ]
  },
  {
    id: 'images',
    title: 'Картинки',
    caption: 'Картинка из проекта, по ссылке и фото пользователя — готовые куски для экрана',
    tools: [
      {
        id: 'local-image',
        title: 'Картинка из проекта',
        short: 'Обложка товара, баннер, иллюстрация',
        icon: 'image',
        mode: 'device',
        useCases: ['Фото блюда или товара в карточке', 'Иллюстрация на пустом экране или в онбординге'],
        code: '<!-- index.axml -->\n<image class="cover" src="/assets/examples/product.jpg" mode="aspectFill" />\n\n/* index.less */\n.cover { width: 100%; height: 200px; border-radius: 16px; }',
        source: 'assets/examples/  ·  путь от корня приложения: /assets/…',
        tryLabel: 'Показать картинку'
      },
      {
        id: 'remote-image',
        title: 'Картинка по ссылке',
        short: 'С бэкенда, с заглушкой при ошибке',
        icon: 'download',
        mode: 'backend',
        useCases: ['Фото товаров из вашего каталога', 'Картинка, которую сгенерировала модель'],
        code: '<!-- index.axml -->\n<image class="cover" src="{{cover}}" mode="aspectFill" onError="onCoverError" />\n\n// index.ts\nonCoverError() {\n  this.setData({ cover: \'/assets/examples/placeholder.png\' });\n}',
        source: 'tools/pages/tool  ·  onImageError',
        tryLabel: 'Загрузить по ссылке'
      },
      {
        id: 'photo-upload',
        title: 'Фото → превью → отправка',
        short: 'Пользователь выбрал фото, видит его, оно уходит на бэкенд',
        icon: 'cameraphoto',
        mode: 'device',
        useCases: ['Фото чека → разбор моделью', 'Фото повреждения для заявки', 'Аватар профиля'],
        code: "try {\n  const path = await device.pickPhoto();\n  this.setData({ photo: path }); // <image src=\"{{photo}}\" />\n  await device.upload('https://your-api.example.com/photo', path, { fileType: 'image' });\n} catch (e) {\n  if (isCancelled(e)) return; // закрыл камеру\n  this.setData({ error: 'Не удалось отправить фото' });\n}",
        source: DEVICE,
        tryLabel: 'Выбрать и отправить'
      }
    ]
  },
  {
    id: 'people',
    title: 'Люди и место',
    caption: 'Контакты, звонок и геопозиция телефона',
    tools: [
      {
        id: 'contact',
        title: 'Контакт из книги',
        short: 'Имя и номер друга',
        icon: 'contacts',
        mode: 'device',
        useCases: ['Кому перевести или с кем разделить счёт', 'Пригласить друга в сбор'],
        code: 'const friend = await device.pickContact();\n// friend.name, friend.phone',
        source: DEVICE,
        tryLabel: 'Выбрать контакт'
      },
      {
        id: 'call',
        title: 'Звонок',
        short: 'Позвонить в поддержку или партнёру',
        icon: 'phone',
        mode: 'device',
        useCases: ['Позвонить в ресторан, курьеру, в поддержку'],
        code: "await device.callPhone('505');",
        source: DEVICE,
        tryLabel: 'Позвонить на 505'
      },
      {
        id: 'geo',
        title: 'Геопозиция',
        short: 'Координаты клиента',
        icon: 'location',
        mode: 'device',
        useCases: ['Ближайшие отделения, банкоматы, партнёры', 'Кэшбэк и предложения рядом', 'Адрес по координатам — на бэкенде: геокодинга в приложении нет'],
        code: 'const { latitude, longitude, accuracy } = await device.location();',
        source: DEVICE,
        tryLabel: 'Узнать координаты'
      }
    ]
  },
  {
    id: 'screen',
    title: 'Экран и отклик',
    caption: 'Нативные окна, буфер, вибрация',
    tools: [
      {
        id: 'clipboard',
        title: 'Буфер обмена',
        short: 'Скопировать и вставить',
        icon: 'copy',
        mode: 'device',
        useCases: ['Скопировать номер счёта или IBAN', 'Вставить реквизиты или код из сообщения'],
        code: "await device.copy('KZ12 8560 0000 0000 0000');\nconst text = await device.paste();",
        source: DEVICE,
        tryLabel: 'Скопировать IBAN'
      },
      {
        id: 'vibrate',
        title: 'Вибрация',
        short: 'Тактильный отклик',
        icon: 'smartphone',
        mode: 'device',
        useCases: ['Подтвердить успешную оплату — короткая', 'Ошибка ввода — длинная'],
        code: 'await device.vibrate();\nawait device.vibrateLong();',
        source: DEVICE,
        tryLabel: 'Вибрировать'
      },
      {
        id: 'date',
        title: 'Выбор даты',
        short: 'Нативное колесо даты и времени',
        icon: 'calendar',
        mode: 'device',
        useCases: ['Дата брони, визита, доставки', 'Период выписки'],
        code: "const date = await device.pickDate('yyyy-MM-dd');",
        source: DEVICE,
        tryLabel: 'Выбрать дату'
      },
      {
        id: 'actions',
        title: 'Меню действий',
        short: 'Нативный список вариантов',
        icon: 'share-1',
        mode: 'device',
        useCases: ['Повторить, поделиться или скачать чек', 'Выбор способа доставки'],
        code: "const i = await device.chooseAction(['Повторить', 'Поделиться']);",
        source: DEVICE,
        tryLabel: 'Показать меню'
      },
      {
        id: 'screen',
        title: 'Не гасить экран',
        short: 'Пока показан QR или инструкция',
        icon: 'sun',
        mode: 'device',
        useCases: ['QR на оплату у кассы', 'Пошаговая инструкция или таймер'],
        code: 'await device.keepScreenOn(true);\n// в onUnload: device.keepScreenOn(false)',
        source: DEVICE,
        tryLabel: 'Не гасить 30 секунд'
      }
    ]
  },
  {
    id: 'data',
    title: 'Данные и сеть',
    caption: 'Хранение на телефоне и свой бэкенд — внешние HTTPS-домены доступны',
    tools: [
      {
        id: 'storage',
        title: 'Хранилище',
        short: 'Сохранить между запусками',
        icon: 'bookmark',
        mode: 'device',
        useCases: ['Черновик формы, чтобы не потерять ввод', 'Избранное, последние адреса', 'Флаг «онбординг пройден»'],
        code: "device.save('draft', { amount: 3500 });\nconst draft = device.load('draft');",
        source: DEVICE,
        tryLabel: 'Посчитать запуски'
      },
      {
        id: 'store',
        title: 'Общее состояние',
        short: 'Данные для нескольких экранов',
        icon: 'wallet',
        mode: 'device',
        useCases: ['Корзина, которую видно на любом экране', 'История заказов и оплат', 'Выбранный адрес или город'],
        code: "const cart = mtkFactory.createStore<CartState>()({\n  name: 'cart',\n  state: { items: [] },\n  reducers: { setItems(s, items) { s.items = items; } },\n  actions: { add(item) { this.reducers.setItems([...this.state.items, item]); } }\n});\n\nconst off = cart.useSubscribe((s) => this.setData({ count: s.items.length }));",
        source: '@bcc/mini-toolkit-query  ·  пример: cases/t1-payments/model/paymentsStore.ts'
      },
      {
        id: 'request',
        title: 'Свой бэкенд',
        short: 'HTTPS-запросы к вашему API',
        icon: 'codeblock',
        mode: 'backend',
        useCases: ['Каталог, заказы, бронирования — ваши данные', 'Бэкенд на Railway, Vercel, своём сервере', 'Мок ответа, пока бэкенда нет — тот же контракт'],
        code: "const getMenu = mtkFactory.createQuery((p) => ({\n  name: 'getMenu',\n  query: { method: 'GET', url: `https://your-api.example.com/menu/${p.id}` },\n  transformResponse: (r) => r.data.items\n}));\n\nconst items = await getMenu.useQuery({ id: 1 });",
        source: '@bcc/mini-toolkit-query — скилл bcc-state',
        tryLabel: 'Запрос к внешнему API'
      },
      {
        id: 'upload',
        title: 'Загрузка файла',
        short: 'Фото, голос, PDF на бэкенд',
        icon: 'share',
        mode: 'backend',
        useCases: ['Фото чека → разбор моделью', 'Голос → текст', 'Документ к заявке'],
        code: "const body = await device.upload(\n  'https://your-api.example.com/upload',\n  path,\n  { name: 'file', fileType: 'image', headers: { Authorization: 'Bearer …' } }\n);",
        source: DEVICE,
        tryLabel: 'Отправить пример'
      },
      {
        id: 'download',
        title: 'Скачивание файла',
        short: 'Файл с бэкенда на телефон',
        icon: 'download',
        mode: 'backend',
        useCases: ['Чек, договор или выписка с вашего бэкенда', 'Сгенерированная моделью картинка — потом previewImages'],
        code: "const path = await device.download('https://your-api.example.com/receipt/42.pdf');\n// path: https://resource/... — для openDocument, previewImages, <image>",
        source: DEVICE,
        tryLabel: 'Скачать пример'
      },
      {
        id: 'network',
        title: 'Состояние сети',
        short: 'Wi-Fi, 4G или нет сети',
        icon: 'wifi',
        mode: 'device',
        useCases: ['Показать «нет сети» вместо вечной загрузки', 'Не грузить видео по мобильной сети'],
        code: 'const { online, type } = await device.network();',
        source: DEVICE,
        tryLabel: 'Проверить сеть'
      }
    ]
  },
  {
    id: 'check',
    title: 'Проверка телефона',
    caption: 'Что из этого работает на вашем устройстве',
    tools: [
      {
        id: 'diagnostics',
        title: 'Диагностика',
        short: 'Прогнать проверки без участия',
        icon: 'settings',
        mode: 'device',
        useCases: ['Проверить Android или старую версию BCC KZ', 'Понять, почему инструмент не сработал'],
        code: '// tools/runners.ts → diagnostics()',
        source: 'tools/runners.ts',
        tryLabel: 'Запустить проверку'
      }
    ]
  }
];

export function findTool(id: string): Tool | undefined {
  for (const g of TOOL_GROUPS) {
    const t = g.tools.find((x) => x.id === id);
    if (t) return t;
  }
  return undefined;
}

export const MODE_LABEL: Record<Tool['mode'], string> = {
  mock: 'Мок в песочнице',
  device: 'Работает на телефоне',
  sdk: 'SDK платформы',
  backend: 'Нужен ваш бэкенд'
};
