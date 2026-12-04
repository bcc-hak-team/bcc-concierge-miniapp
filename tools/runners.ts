// «Попробовать» для каждого инструмента: вызов + человекочитаемый результат.
// Это демо — в своём экране зовите те же функции напрямую (см. catalog.ts → code).
//
// Демо сети ходят на публичные эхо-сервисы (httpbin, postman-echo) и
// отправляют туда только тестовые данные — никогда не фото или голос клиента.

import { identityBridge, paymentBridge } from '@shared/api/platform';
import { getSdk, platformSdk } from '@shared/api/platform';
import { ai } from '@shared/api/ai';
import { device, isCancelled } from '@shared/api/device';

export interface RunResult {
  ok: boolean;
  title: string;
  description: string;
  /** Картинка под результатом: путь /assets/…, https://resource/… или URL. */
  image?: string;
}

const PAYMENT_TEXT: Record<string, string> = {
  held: 'Сумма заблокирована — заказ можно подтверждать',
  declined: 'Банк отказал',
  cancelled: 'Клиент закрыл шторку',
  timeout: 'Платформа не ответила вовремя'
};

const SAMPLE_PDF = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';
const SAMPLE_IMAGE = 'https://httpbin.org/image/png';
const SAMPLE_SOUND = 'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3';

const ok = (title: string, description = ''): RunResult => ({ ok: true, title, description });

const RUNNERS: Record<string, () => Promise<RunResult>> = {
  // ---------- Платформа ----------
  async payment() {
    const res = await paymentBridge.holdAmount({ orderId: Date.now() % 100000, totalAmount: 3500, description: 'Демо инструмента' });
    return { ok: res.status === 'held', title: `status: ${res.status}`, description: PAYMENT_TEXT[res.status] || '' };
  },
  async identity() {
    const me = await identityBridge.getIdentity();
    return ok(`${me.firstName} ${me.lastName}`, `+${me.phoneNumber} · bankUserId: ${me.bankUserId}`);
  },
  async share() {
    const res = await platformSdk.share({ title: 'BCC', content: 'Мини-приложение на хакатоне BCC', url: 'https://bcc.kz' });
    return res.shared ? ok('Отправлено', res.channel ? `Канал: ${res.channel}` : '') : { ok: false, title: 'Не отправлено', description: 'Шит закрыт' };
  },
  async settings() {
    await platformSdk.openSettings();
    return ok('Настройки открыты');
  },

  // ---------- AI ----------
  async ai() {
    const answer = await ai.ask([{ role: 'user', content: 'Привет! Что ты умеешь?' }]);
    return ok('Ответ модели', answer.content);
  },
  async voice() {
    const rec = await device.record(3);
    return ok(`Записано ${rec.duration.toFixed(1)} с`, 'Дальше — device.upload(...) на ваш бэкенд, там распознавание');
  },
  async sound() {
    await device.play(SAMPLE_SOUND);
    return ok('Звук проигран', 'Озвучку ответа модели делайте так же: синтез на бэкенде, mp3 по ссылке');
  },
  stream() {
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setTimeout(() => {
        ws.close();
        resolve({ ok: false, title: 'Нет ответа', description: 'Эхо-сервер не ответил за 10 с' });
      }, 10000);
      const ws = device.openSocket('wss://ws.postman-echo.com/raw', {
        onOpen: () => ws.send('Привет от мини-приложения'),
        onMessage: (text) => {
          clearTimeout(timer);
          ws.close();
          resolve(ok(`Эхо за ${Date.now() - started} мс`, text));
        },
        onError: (message) => {
          clearTimeout(timer);
          resolve({ ok: false, title: 'Ошибка сокета', description: message });
        }
      });
    });
  },

  // ---------- Камера и файлы ----------
  async scan() {
    return ok('Код считан', await device.scanQR());
  },
  async photo() {
    return ok('Фото получено', await device.pickPhoto());
  },
  async video() {
    return ok('Видео получено', await device.pickVideo());
  },
  async file() {
    const file = await device.pickFile();
    return ok(file.name || 'Документ выбран', file.path);
  },
  async document() {
    await device.openDocument(SAMPLE_PDF);
    return ok('Документ открыт');
  },
  async preview() {
    await device.previewImages([SAMPLE_IMAGE]);
    return ok('Картинка показана');
  },

  // ---------- Картинки ----------
  async 'local-image'() {
    return { ...ok('Картинка из assets/examples', 'Лежит в основном пакете: держите такие файлы маленькими (эта — 15 КБ)'), image: '/assets/examples/product.jpg' };
  },
  async 'remote-image'() {
    return { ...ok('Картинка по ссылке', 'Если ссылка не откроется, вместо картинки встанет заглушка'), image: SAMPLE_IMAGE };
  },
  async 'photo-upload'() {
    const path = await device.pickPhoto();
    const body = await device.upload('https://postman-echo.com/post', path, { fileType: 'image', formData: { demo: 'bcc' } });
    return { ...ok('Фото отправлено', `Сервер вернул ${body.length} символов`), image: path };
  },

  // ---------- Люди и место ----------
  async contact() {
    const friend = await device.pickContact();
    return ok(friend.name, 'Номер получен — в демо не показываем');
  },
  async call() {
    await device.callPhone('505');
    return ok('Телефон предложил позвонить');
  },
  async geo() {
    const geo = await device.location();
    return ok('Координаты получены', `Точность ${Math.round(geo.accuracy)} м`);
  },

  // ---------- Экран и отклик ----------
  async clipboard() {
    await device.copy('KZ12 8560 0000 0000 0000');
    return ok('Скопировано', 'KZ12 8560 0000 0000 0000');
  },
  async vibrate() {
    await device.vibrate();
    return ok('Готово', 'Телефон коротко завибрировал');
  },
  async date() {
    return ok('Дата выбрана', await device.pickDate());
  },
  async actions() {
    const items = ['Повторить', 'Поделиться', 'Скачать чек'];
    return ok(`Выбрано: ${items[await device.chooseAction(items)]}`);
  },
  async screen() {
    await device.keepScreenOn(true);
    setTimeout(() => device.keepScreenOn(false).catch(() => undefined), 30000);
    return ok('Экран не погаснет 30 секунд');
  },

  // ---------- Данные и сеть ----------
  async storage() {
    const n = (device.load<number>('tools-demo-runs') || 0) + 1;
    device.save('tools-demo-runs', n);
    return ok(`Запусков демо: ${n}`, 'Значение переживёт перезапуск мини-приложения');
  },
  request() {
    return new Promise((resolve) => {
      const started = Date.now();
      my.request({
        url: 'https://httpbin.org/get',
        method: 'GET',
        success: () => resolve(ok(`Ответ за ${Date.now() - started} мс`, 'Внешний HTTPS-домен доступен')),
        fail: (e: { errorMessage?: string }) => resolve({ ok: false, title: 'Запрос не прошёл', description: (e && e.errorMessage) || '' })
      });
    });
  },
  async download() {
    const path = await device.download(SAMPLE_PDF);
    return ok('Файл скачан', path);
  },
  async upload() {
    const path = await device.download(SAMPLE_IMAGE);
    const body = await device.upload('https://postman-echo.com/post', path, { formData: { demo: 'bcc' } });
    return ok('Файл отправлен', `Сервер вернул ${body.length} символов`);
  },
  async network() {
    const net = await device.network();
    return net.online ? ok(`Сеть: ${net.type}`) : { ok: false, title: 'Нет сети', description: '' };
  },

  // ---------- Проверка ----------
  diagnostics
};

/**
 * Прогон проверок без участия пользователя: что из инструментов работает на
 * этом телефоне. «API 不存在» в ответе контейнера значит, что нативной части нет.
 */
async function diagnostics(): Promise<RunResult> {
  const checks: Array<[string, () => Promise<unknown>]> = [
    ['Сеть', () => device.network()],
    ['Внешний HTTPS', () => RUNNERS.request().then((r) => (r.ok ? r : Promise.reject(new Error(r.title))))],
    ['WebSocket', () => RUNNERS.stream().then((r) => (r.ok ? r : Promise.reject(new Error(r.title))))],
    ['Скачивание', () => device.download(SAMPLE_IMAGE)],
    ['Геопозиция', () => device.location()],
    ['Буфер обмена', () => device.paste()],
    ['Хранилище', async () => device.save('diag', 1)],
    ['SDK платформы', () => getSdk()]
  ];
  const lines: string[] = [];
  let failed = 0;
  for (const [name, run] of checks) {
    try {
      await run();
      lines.push(`✓ ${name}`);
    } catch (e) {
      failed++;
      lines.push(`✗ ${name}: ${e instanceof Error ? e.message : e && typeof e === 'object' ? JSON.stringify(e) : String(e)}`);
    }
  }
  const info = my.getSystemInfoSync() as { platform?: string; version?: string; system?: string; app?: string };
  return {
    ok: failed === 0,
    title: failed ? `Не прошло: ${failed} из ${checks.length}` : `Всё работает (${checks.length})`,
    description: `${info.platform || ''} ${info.system || ''}, ${info.app || 'BCC KZ'} ${info.version || ''}\n${lines.join('\n')}`
  };
}

export async function runTool(id: string): Promise<RunResult> {
  const run = RUNNERS[id];
  if (!run) return { ok: false, title: 'Нет демо', description: 'Посмотрите пример кода выше' };
  try {
    return await run();
  } catch (e) {
    if (isCancelled(e)) return { ok: false, title: 'Отменено', description: 'Окно закрыто' };
    return { ok: false, title: 'Не получилось', description: e instanceof Error ? e.message : e && typeof e === 'object' ? JSON.stringify(e) : String(e) };
  }
}
