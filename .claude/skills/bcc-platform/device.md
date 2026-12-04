# `device` — телефон: точные сигнатуры и примеры

Источник правды — `src/shared/api/device/index.ts`. Всё ниже проверено вызовом на iPhone в BCC KZ 4.45 (`bridges.md`); Android не проверялся — на нём сначала прогоните «Инструменты» → «Диагностика».

```ts
import { device, isCancelled, DeviceError } from '@shared/api/device';
```

## Ошибки и отмена

- Любой отказ — `DeviceError` (`message`, `code` — код контейнера).
- `isCancelled(e)` — `true`, если `code === 11` (пользователь закрыл окно) или `code === -1` (окно закрыли, а ответа так и не пришло — сработал таймаут). Это **не ошибка**: тихо выйти, ничего не показывать.
- API нет в окружении (симулятор BCCGalaxy, старая версия BCC KZ) — `DeviceError` с текстом «`my.<api>` недоступен в этом окружении», без `code`.

Шаблон обработчика:

```ts
async onScan() {
  try {
    const code = await device.scanQR();
    this.setData({ code });
  } catch (e) {
    if (isCancelled(e)) return;                       // закрыл сканер — это нормально
    console.error('[scan]', e);
    this.setData({ error: (e as Error).message });    // показать текстом на экране
  }
}
```

## Сигнатуры

| Метод | Возвращает | Заметки |
|---|---|---|
| `scanQR()` | `Promise<string>` | QR и штрихкоды. Отмена на iOS не отвечает → через 120 с `code: -1` |
| `pickPhoto()` | `Promise<string>` | путь `https://resource/…` — сразу в `<image src>` или `upload` |
| `pickVideo()` | `Promise<string>` | до 60 с, камера или галерея |
| `pickFile()` | `Promise<{ path: string; name?: string }>` | документ из «Файлов» |
| `openDocument(url, fileType = 'pdf')` | `Promise<void>` | `fileType`: `'pdf' \| 'doc' \| 'docx' \| 'xls' \| 'xlsx' \| 'ppt' \| 'pptx'`; сам скачивает и открывает |
| `previewImages(urls, current = 0)` | `Promise<void>` | полноэкранный просмотр с листанием |
| `pickContact()` | `Promise<{ name: string; phone: string }>` | |
| `callPhone(number)` | `Promise<void>` | телефон сам спросит подтверждение |
| `location()` | `Promise<{ latitude: number; longitude: number; accuracy: number }>` | без адреса; таймаут 15 с |
| `showOnMap(p)` | — | **не использовать**: `openLocation` в BCC KZ показывает пустую белую карту |
| `record(seconds)` | `Promise<{ path: string; duration: number }>` | aac; распознавание — на бэкенде |
| `play(src)` | `Promise<void>` | резолвится, когда звук доиграл |
| `upload(url, filePath, opts?)` | `Promise<string>` | тело ответа строкой; `opts`: `name` (поле формы, по умолчанию `'file'`), `fileType: 'image' \| 'video' \| 'audio'` (по умолчанию `'image'`), `formData`, `headers` |
| `download(url)` | `Promise<string>` | локальный путь для `openDocument`, `previewImages`, `<image>` |
| `openSocket(url, handlers)` | `{ send(text), close() }` | синхронно; см. ниже |
| `network()` | `Promise<{ online: boolean; type: string }>` | `type`: `WIFI`, `4G`, … |
| `copy(text)` / `paste()` | `Promise<void>` / `Promise<string>` | |
| `vibrate()` / `vibrateLong()` | `Promise<void>` | |
| `keepScreenOn(on)` | `Promise<void>` | верните `false` в `onUnload` |
| `pickDate(format = 'yyyy-MM-dd')` | `Promise<string>` | `format`: `'yyyy-MM-dd' \| 'HH:mm' \| 'yyyy-MM-dd HH:mm'`. Отмена не отвечает → через 120 с `code: -1` |
| `chooseAction(items)` | `Promise<number>` | индекс пункта; закрыли меню → `code: 11` |
| `save(key, value)` | `void` | синхронно, до 10 МБ на всё приложение |
| `load<T>(key)` | `T \| null` | синхронно |

## Рецепты

**Фото → бэкенд (OCR, разбор чека, vision-модель):**

```ts
const path = await device.pickPhoto();
const body = await device.upload('https://your-api.example.com/receipt', path, {
  name: 'photo',
  formData: { orderId: '42' }
});
const result = JSON.parse(body);
```

**Голос → текст** (распознавания на телефоне нет):

```ts
const rec = await device.record(5);
const text = await device.upload('https://your-api.example.com/speech', rec.path, {
  name: 'audio',
  fileType: 'audio'
});
```

**Озвучка ответа:** бэкенд синтезирует mp3 и отдаёт ссылку → `await device.play(url)`.

**Ответ модели по кусочкам** (`my.request` отдаёт ответ только целиком):

```ts
BccPage({
  socket: null as null | { send(t: string): void; close(): void },
  data: { text: '' },

  onAsk() {
    const ws = device.openSocket('wss://your-api.example.com/chat', {
      onOpen: () => ws.send(JSON.stringify({ q: 'Привет' })),
      onMessage: (chunk) => this.setData({ text: this.data.text + chunk }),
      onError: (msg) => console.error('[ws]', msg),
      onClose: () => { this.socket = null; }
    });
    this.socket = ws;
  },

  onUnload() {
    if (this.socket) this.socket.close();   // иначе сокет живёт после ухода с экрана
  }
});
```

- `openSocket` сам ставит `multiple: true` и достаёт текст из `msg.data.data` (так приходит в BCC KZ). Если зовёте `my.connectSocket` где-то ещё — без `multiple: true` сокет общий на всё приложение: новый закрывает предыдущий.
- `openSocket` бросает `DeviceError` синхронно, если WebSocket недоступен, — оберните в `try`.

**PDF по ссылке:** `await device.openDocument('https://your-api.example.com/receipt/42.pdf')`. Нужен заголовок авторизации — это `bcc.files.openDocument({ url, headers })` из SDK (не проверялся в BCC KZ 4.45; по документации SDK заголовки работают с BCC KZ 4.47.0).

**Черновик формы между запусками:**

```ts
onLoad() { this.setData({ draft: device.load<Draft>('order-draft') || EMPTY }); },
onInput(value: string) { device.save('order-draft', { ...this.data.draft, comment: value }); }
```

Данные, которые видят несколько экранов, — в стор MTK (`saveToStorage`), скилл `bcc-state`.

## Нужен метод, которого нет

1. Проверьте в `bridges.md`, что вызов реально работает в BCC KZ. «Есть в `my`» и `my.canIUse` → `true` ничего не значат: верить можно только вызову на телефоне.
2. Добавьте метод в `src/shared/api/device/index.ts` через `call(api, params, timeoutMs)`. Если у API отмена может не ответить (как у сканера) — передайте таймаут.
3. Допишите инструмент в `tools/catalog.ts` и демо в `tools/runners.ts`, прогоните «Попробовать» на телефоне.
