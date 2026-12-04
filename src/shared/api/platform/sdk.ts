// SDK платформы для хакатона — bcc-sandbox-sdk (MIT), лежит в libs/.
//
// Тот же API `bcc.*`, что у боевого SDK BCC, но без банковских серверов:
// вход отдаёт тестового пользователя, оплата идёт в песочницу. Всё, что
// просит у супераппа (вход, оплата, «Поделиться», настройки), работает
// только на телефоне в приложении-песочнице bcc sandbox. В симуляторе BCCGalaxy SDK не
// инициализируется — мосты identityBridge и paymentBridge тогда берут моки.
//
// Экраны зовут не этот файл, а мосты (`@shared/api/platform`) и platformSdk.
// Документация SDK — node_modules/bcc-sandbox-sdk/README.md.

import bcc from 'bcc-sandbox-sdk';
import { env } from '../env';

type Bcc = typeof bcc;

/** Тестовый пользователь, которого отдаёт вход в песочнице. */
export interface SandboxUser {
  /** Идентификатор клиента (`sub`). */
  id: string;
  firstName: string;
  lastName: string;
  /** Телефон как отдаёт платформа, например +77000000000. */
  phone: string;
  email?: string;
}

export interface SandboxPayment {
  /** Сумма в тенге. */
  amount: number;
  /** Ваш номер заказа — вернётся в ответе и в логах. */
  refId: string;
  description?: string;
}

const INIT_TIMEOUT_MS = 5000;
/** Вход и оплата ждут человека в шторке супераппа. */
const SIGN_IN_TIMEOUT_MS = 60000;
const PAY_TIMEOUT_MS = 120000;

export class SdkTimeoutError extends Error {
  constructor(what: string) {
    super(`${what}: суперапп не ответил`);
    this.name = 'SdkTimeoutError';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new SdkTimeoutError(what)), ms);
  });
  return Promise.race([promise, timeout]).then(
    (value) => {
      clearTimeout(timer);
      return value;
    },
    (error) => {
      clearTimeout(timer);
      throw error;
    }
  );
}

/** Код ошибки SDK «пользователь закрыл окно» (шит «Поделиться», шторки супераппа). */
export const SDK_CANCELLED = 11;

/**
 * SDK отклоняет промисы не Error, а объектом ответа супераппа:
 * `{ success: false, error: 11, errorMessage: '…' }`. Без перевода в Error
 * на экране выходит «[object Object]». `code` — поле `error` из ответа.
 */
export function sdkError(e: unknown): Error & { code?: number | string } {
  if (e instanceof Error) return e;
  const r = (e && typeof e === 'object' ? e : {}) as { error?: number | string; errorMessage?: string; message?: string };
  const err = new Error(r.errorMessage || r.message || (e && typeof e === 'object' ? JSON.stringify(e) : String(e))) as Error & {
    code?: number | string;
  };
  err.code = r.error;
  return err;
}

let ready: Promise<Bcc> | null = null;

/**
 * SDK, инициализированный один раз. В симуляторе — отказ через 5 с,
 * и он запоминается до перезапуска: повторные вызовы не ждут снова.
 */
export function getSdk(): Promise<Bcc> {
  if (!ready) {
    const appId = (my as unknown as { getAppIdSync?: () => { appId?: string } }).getAppIdSync;
    const miniAppId = (appId && appId().appId) || 'hackathon';
    const init = bcc.core.initialize(getApp(), { passport: { miniAppId } }).then(() => bcc);
    ready = withTimeout(init, INIT_TIMEOUT_MS, 'SDK платформы').catch((e) => {
      throw e instanceof SdkTimeoutError ? new Error('SDK платформы не ответил — проверьте на телефоне в приложении bcc sandbox') : e;
    });
  }
  return ready;
}

/** Есть ли SDK: true на телефоне в песочнице, false в симуляторе. */
export async function hasSdk(): Promise<boolean> {
  try {
    await getSdk();
    return true;
  } catch (e) {
    return false;
  }
}

export const platformSdk = {
  /**
   * Вход клиента. Суперапп показывает свою шторку; после подтверждения SDK
   * хранит сессию песочницы, повторный вызов отвечает сразу.
   */
  async signIn(): Promise<void> {
    const sdk = await getSdk();
    const res = await withTimeout(sdk.auth.authorize(), SIGN_IN_TIMEOUT_MS, 'Вход').catch((e: unknown) => {
      throw sdkError(e);
    });
    console.log('[sdk] auth.authorize →', res);
  },

  /** Клиент: входит, если ещё не вошёл, и отдаёт тестового пользователя. */
  async user(): Promise<SandboxUser> {
    await platformSdk.signIn();
    const sdk = await getSdk();
    const [info, profile] = await Promise.all([sdk.auth.getUserInfo(), sdk.auth.getClientProfile()]);
    return {
      id: info.sub,
      firstName: profile.userInfo.firstName || info.firstName || '',
      lastName: profile.userInfo.lastName || info.lastName || '',
      phone: profile.userInfo.phone || info.preferred_username || '',
      email: profile.userInfo.email || info.email
    };
  },

  /** Выйти: SDK стирает сессию песочницы. */
  async signOut(): Promise<void> {
    const sdk = await getSdk();
    await sdk.auth.logout().catch((e: unknown) => {
      throw sdkError(e);
    });
  },

  /**
   * Оплата через шторку супераппа. Сначала вход. Возвращает ответ супераппа
   * как есть, ошибку — как есть: разбирает их paymentBridge.
   */
  async pay(p: SandboxPayment): Promise<Record<string, unknown>> {
    await platformSdk.signIn();
    const sdk = await getSdk();
    const res = await withTimeout(
      sdk.payment.pay({
        serviceId: env.paymentServiceId,
        purchaseSum: p.amount,
        refId: p.refId,
        description: p.description
      }),
      PAY_TIMEOUT_MS,
      'Оплата'
    );
    console.log('[sdk] payment.pay →', res);
    return res as Record<string, unknown>;
  },

  /** Системный шит «Поделиться»: ссылка на заказ, приглашение, чек. */
  async share(p: { title?: string; content: string; url: string }): Promise<{ shared: boolean; channel?: string }> {
    const sdk = await getSdk();
    try {
      const res = await sdk.share.open(p);
      return { shared: !!res.success, channel: res.channel };
    } catch (e) {
      const err = sdkError(e);
      // Закрыть шит, ничего не отправив, — обычный исход, а не ошибка.
      if (Number(err.code) === SDK_CANCELLED) return { shared: false };
      throw err;
    }
  },

  /** Системные настройки приложения — экран «дайте доступ к камере / гео». Только iOS. */
  async openSettings(): Promise<void> {
    const sdk = await getSdk();
    if (!sdk.core.canUse('settings.open')) {
      throw new Error('Системные настройки из мини-приложения открываются только на iOS');
    }
    await sdk.settings.open().catch((e: unknown) => {
      throw sdkError(e);
    });
  }
};
