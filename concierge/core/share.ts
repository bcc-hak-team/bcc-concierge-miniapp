// «Поделиться»: на телефоне в bcc.sandbox — системный шит через SDK,
// в симуляторе — копия ссылки в буфер. Ссылки демо, ведут на тестовую страницу.
import { platformSdk, hasSdk } from '@shared/api/platform';
import { device } from '@shared/api/device';

export async function shareLink(title: string, content: string, url: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (await hasSdk()) {
    try {
      const r = await platformSdk.share({ title, content, url });
      return r.shared ? 'shared' : 'cancelled';
    } catch (e) {
      // упадём в копирование
    }
  }
  await device.copy(content + ' ' + url).catch(() => undefined);
  return 'copied';
}
