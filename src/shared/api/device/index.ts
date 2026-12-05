// Возможности телефона: сканер, камера, файлы, контакты, геопозиция,
// микрофон, сеть, буфер обмена, вибрация, хранилище.
//
// Это системные API контейнера (my.*), не данные супераппа: они работают и в
// песочнице, и в бою без моков. Экраны зовут их через этот модуль, а не my.*
// напрямую: так их проще подменить в тестах и найти по коду.
//
// Всё здесь проверено на iPhone в BCC KZ 4.45 (docs/bridges-probe.md).
// Чего в BCC KZ нет — биометрии, распознавания и синтеза речи на телефоне,
// OCR, геокодинга, chooseLocation, — сюда не добавлено: делайте это на бэкенде.
//
// Важная особенность: у сканера и выбора даты отмена на iOS не вызывает ни
// success, ни fail. Поэтому у таких вызовов есть таймаут — иначе экран будет
// ждать вечно.
//
// В симуляторе BCCGalaxy часть API недоступна (камера, сканер, микрофон) — вызов
// вернёт ошибку, проверяйте на телефоне.

type MyFn = (p: Record<string, unknown>) => unknown;

const myAny = my as unknown as Record<string, MyFn | undefined>;
let activeRecorder: RecorderManager | null = null;

/** Ошибка моста: code — код контейнера (11 — пользователь отменил). */
export class DeviceError extends Error {
  code?: number;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

/** Пользователь закрыл окно — нормальный исход, не ошибка для показа. */
export function isCancelled(e: unknown): boolean {
  return e instanceof DeviceError && (e.code === 11 || e.code === -1);
}

function call<T>(api: string, params: Record<string, unknown> = {}, timeoutMs = 0): Promise<T> {
  return new Promise((resolve, reject) => {
    const fn = myAny[api];
    if (typeof fn !== 'function') {
      reject(new DeviceError(`my.${api} недоступен в этом окружении`));
      return;
    }
    let done = false;
    const timer = timeoutMs
      ? setTimeout(() => {
          if (done) return;
          done = true;
          reject(new DeviceError('Окно закрыто без ответа', -1));
        }, timeoutMs)
      : null;
    fn({
      ...params,
      success: (res: T) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(res);
      },
      fail: (err: { errorMessage?: string; error?: number }) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        reject(new DeviceError(err && err.errorMessage ? err.errorMessage : `my.${api}: ошибка ${err && err.error}`, err && err.error));
      }
    });
  });
}

const firstPath = (res: { apFilePaths?: string[]; filePaths?: string[]; tempFiles?: { path: string }[] }): string => {
  const paths = res.apFilePaths || res.filePaths || (res.tempFiles || []).map((f) => f.path);
  if (!paths.length) throw new DeviceError('Файл не выбран', 11);
  return paths[0];
};

export interface PickedFile {
  /** Путь вида https://resource/... — годится для uploadFile и <image src>. */
  path: string;
  name?: string;
}

export interface Contact {
  name: string;
  phone: string;
}

export interface Location {
  latitude: number;
  longitude: number;
  /** Точность в метрах. */
  accuracy: number;
}

export interface Recording {
  path: string;
  /** Длительность в секундах. */
  duration: number;
}

export interface Socket {
  send(text: string): void;
  close(): void;
}

export interface SocketHandlers {
  onOpen?: () => void;
  onMessage: (text: string) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

/** Сколько ждать сканер и пикеры, у которых отмена не возвращает ответ. */
const SILENT_CANCEL_TIMEOUT_MS = 120000;

export const device = {
  // ---------- Камера и файлы ----------

  /** Сканировать QR или штрихкод. Вернёт строку из кода. */
  async scanQR(): Promise<string> {
    const res = await call<{ code: string }>('scan', { scanType: ['qrCode', 'barCode'] }, SILENT_CANCEL_TIMEOUT_MS);
    return res.code;
  },

  /** Сделать фото или выбрать из галереи. Вернёт путь к файлу. */
  async pickPhoto(): Promise<string> {
    return firstPath(await call('chooseImage', { count: 1, sourceType: ['camera', 'album'] }));
  },

  /** Снять или выбрать видео. */
  async pickVideo(): Promise<string> {
    const res = await call<{ filePath?: string; tempFilePath?: string; apFilePath?: string }>('chooseVideo', {
      sourceType: ['camera', 'album'],
      maxDuration: 60
    });
    const path = res.apFilePath || res.tempFilePath || res.filePath;
    if (!path) throw new DeviceError('Видео не выбрано', 11);
    return path;
  },

  /** Выбрать документ из «Файлов» телефона (PDF, DOCX, …). */
  async pickFile(): Promise<PickedFile> {
    const res = await call<{ apFilePath: string; fileName?: string }>('chooseFileFromDisk');
    return { path: res.apFilePath, name: res.fileName };
  },

  /** Скачать документ и открыть его во встроенном просмотре. */
  async openDocument(url: string, fileType: 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'ppt' | 'pptx' = 'pdf'): Promise<void> {
    const path = await device.download(url);
    await call('openDocument', { filePath: path, fileType });
  },

  /** Картинки на весь экран с листанием. */
  async previewImages(urls: string[], current = 0): Promise<void> {
    await call('previewImage', { urls, current });
  },

  // ---------- Люди и звонки ----------

  /** Выбрать контакт из телефонной книги. */
  async pickContact(): Promise<Contact> {
    const res = await call<{ name: string; mobile: string }>('choosePhoneContact');
    return { name: res.name, phone: res.mobile };
  },

  /** Позвонить: телефон покажет подтверждение. */
  async callPhone(number: string): Promise<void> {
    await call('makePhoneCall', { number });
  },

  // ---------- Геопозиция ----------

  /**
   * Координаты телефона. Адрес по координатам (геокодинг) в BCC KZ не
   * работает — получайте его на своём бэкенде.
   */
  async location(): Promise<Location> {
    const res = await call<{ latitude: string; longitude: string; accuracy: string }>('getLocation', { type: 0 }, 15000);
    return { latitude: Number(res.latitude), longitude: Number(res.longitude), accuracy: Number(res.accuracy) };
  },

  /** Показать точку на карте в нативном окне. */
  async showOnMap(p: { latitude: number; longitude: number; name: string; address?: string }): Promise<void> {
    await call('openLocation', { ...p, latitude: String(p.latitude), longitude: String(p.longitude), address: p.address || '' });
  },

  // ---------- Микрофон и звук ----------

  /**
   * Записать голос до указанного лимита; контейнер сам завершит запись.
   * Файл можно передать на бэкенд через device.upload(...).
   */
  record(seconds: number): Promise<Recording> {
    return new Promise((resolve, reject) => {
      const getManager = myAny.getRecorderManager as unknown as (() => RecorderManager) | undefined;
      if (typeof getManager !== 'function') {
        reject(new DeviceError('Микрофон недоступен в этом окружении'));
        return;
      }
      const rec = getManager();
      activeRecorder = rec;
      rec.onStop((res) => {
        if (activeRecorder === rec) activeRecorder = null;
        resolve({ path: res.tempFilePath, duration: Number(res.duration) || 0 });
      });
      rec.onError((e) => {
        if (activeRecorder === rec) activeRecorder = null;
        reject(new DeviceError((e && e.errorMessage) || 'Не удалось записать звук', e && e.error));
      });
      try {
        // В mPaaS доступны только AAC и PCM; просим mono PCM 16 kHz,
        // чтобы сервер мог упаковать запись в WAV для speech-to-text API.
        rec.start({ duration: seconds * 1000, format: 'pcm', sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 64000 });
      } catch (e) {
        if (activeRecorder === rec) activeRecorder = null;
        reject(new DeviceError(e instanceof Error ? e.message : 'Не удалось начать запись'));
      }
    });
  },

  /** Остановить текущую запись по повторному нажатию на микрофон. */
  stopRecording(): void {
    if (activeRecorder) activeRecorder.stop();
  },

  /** Проиграть звук по URL. */
  play(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const create = myAny.createInnerAudioContext as unknown as (() => AudioContext) | undefined;
      if (typeof create !== 'function') {
        reject(new DeviceError('Звук недоступен в этом окружении'));
        return;
      }
      const audio = create();
      audio.onEnded(() => {
        audio.destroy();
        resolve();
      });
      audio.onError((e) => reject(new DeviceError((e && e.errorMessage) || 'Не удалось проиграть звук')));
      audio.src = src;
      audio.play();
    });
  },

  // ---------- Сеть ----------

  /**
   * Отправить файл (фото, голос, документ) на свой бэкенд multipart-запросом.
   * Вернёт тело ответа строкой.
   */
  async upload(url: string, filePath: string, opts: { name?: string; fileType?: 'image' | 'video' | 'audio'; formData?: Record<string, string>; headers?: Record<string, string> } = {}): Promise<string> {
    const res = await call<{ data: string }>('uploadFile', {
      url,
      filePath,
      fileName: opts.name || 'file',
      fileType: opts.fileType || 'image',
      formData: opts.formData || {},
      header: opts.headers || {}
    });
    return res.data;
  },

  /** Скачать файл; вернёт путь для openDocument, previewImage, <image>. */
  async download(url: string): Promise<string> {
    const res = await call<{ apFilePath?: string; tempFilePath?: string }>('downloadFile', { url });
    const path = res.apFilePath || res.tempFilePath;
    if (!path) throw new DeviceError('Файл не скачался');
    return path;
  },

  /**
   * WebSocket — например, ответ LLM по кусочкам: my.request отдаёт ответ
   * только целиком. multiple: true обязателен — без него сокет общий на всё
   * приложение.
   */
  openSocket(url: string, h: SocketHandlers): Socket {
    const connect = myAny.connectSocket as unknown as ((p: Record<string, unknown>) => SocketTask) | undefined;
    if (typeof connect !== 'function') throw new DeviceError('WebSocket недоступен в этом окружении');
    const task = connect({ url, multiple: true });
    if (h.onOpen) task.onOpen(h.onOpen);
    // В BCC KZ сообщение приходит как { data: { data: '...' } }.
    task.onMessage((m) => {
      const d = m && m.data;
      h.onMessage(typeof d === 'string' ? d : d && typeof d.data === 'string' ? d.data : JSON.stringify(d));
    });
    task.onError((e) => h.onError && h.onError((e && e.errorMessage) || 'Ошибка сокета'));
    task.onClose(() => h.onClose && h.onClose());
    return {
      send: (text) => task.send({ data: text }),
      close: () => task.close({})
    };
  },

  /** Тип сети: WIFI, 4G, …; false — сети нет. */
  async network(): Promise<{ online: boolean; type: string }> {
    const res = await call<{ networkAvailable: boolean; networkType: string }>('getNetworkType');
    return { online: res.networkAvailable, type: res.networkType };
  },

  // ---------- Экран и отклик ----------

  /** Скопировать текст (реквизиты, промокод, номер заказа). */
  async copy(text: string): Promise<void> {
    await call('setClipboard', { text });
  },

  /** Прочитать текст из буфера (вставить код из SMS, реквизиты). */
  async paste(): Promise<string> {
    const res = await call<{ text: string }>('getClipboard');
    return res.text || '';
  },

  /** Короткая вибрация — подтверждение действия. */
  async vibrate(): Promise<void> {
    await call('vibrateShort');
  },

  /** Длинная вибрация — ошибка или важное событие. */
  async vibrateLong(): Promise<void> {
    await call('vibrateLong');
  },

  /** Не гасить экран — пока показан QR на оплату или идёт пошаговая инструкция. */
  async keepScreenOn(on: boolean): Promise<void> {
    await call('setKeepScreenOn', { keepScreenOn: on });
  },

  /** Нативный выбор даты. Вернёт строку в формате format или отклонит при отмене. */
  async pickDate(format: 'yyyy-MM-dd' | 'HH:mm' | 'yyyy-MM-dd HH:mm' = 'yyyy-MM-dd'): Promise<string> {
    const res = await call<{ date: string }>('datePicker', { format }, SILENT_CANCEL_TIMEOUT_MS);
    return res.date;
  },

  /** Нативное меню выбора действия. Вернёт индекс пункта. */
  async chooseAction(items: string[]): Promise<number> {
    const res = await call<{ index: number }>('showActionSheet', { items });
    if (res.index < 0) throw new DeviceError('Меню закрыто', 11);
    return res.index;
  },

  // ---------- Хранилище ----------

  /** Сохранить значение между запусками (черновик формы, настройки). */
  save(key: string, value: unknown): void {
    my.setStorageSync({ key, data: value });
  },

  /** Прочитать сохранённое значение; null, если нет. */
  load<T>(key: string): T | null {
    const res = my.getStorageSync({ key }) as { data?: T } | undefined;
    return res && res.data !== undefined && res.data !== null ? res.data : null;
  }
};

// Минимальные типы объектов контейнера, которых нет в @mini-types.
interface RecorderManager {
  start(p: { duration: number; format: string; sampleRate?: number; numberOfChannels?: number; encodeBitRate?: number }): void;
  stop(): void;
  onStop(cb: (res: { tempFilePath: string; duration: number | string }) => void): void;
  onError(cb: (e: { error?: number; errorMessage?: string }) => void): void;
}

interface AudioContext {
  src: string;
  play(): void;
  destroy(): void;
  onEnded(cb: () => void): void;
  onError(cb: (e: { errorMessage?: string }) => void): void;
}

interface SocketTask {
  onOpen(cb: () => void): void;
  onMessage(cb: (m: { data?: string | { data?: string } }) => void): void;
  onError(cb: (e: { errorMessage?: string }) => void): void;
  onClose(cb: () => void): void;
  send(p: { data: string }): void;
  close(p: Record<string, unknown>): void;
}
