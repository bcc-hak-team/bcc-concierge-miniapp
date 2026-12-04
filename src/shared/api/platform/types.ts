// Контракты платформенных мостов — что мини-апп получает от супераппа.
//
// На телефоне в приложении-песочнице bcc sandbox мосты клиента и оплаты идут через SDK песочницы
// (sdk.ts, bcc-sandbox-sdk). В симуляторе BCCGalaxy SDK нет — тогда работают
// моки (*/mockAdapter.ts), и исход оплаты переключается на экране «Мосты
// платформы» без правки кода. Остальные мосты (гео, пуши, файлы) — моки.
//
// Экраны НИКОГДА не зовут my.* или SDK для платформенных вещей напрямую —
// только через эти контракты. Недостающий мост описывается здесь, потом
// пишется мок.

/** Клиент банка: кто открыл мини-приложение. */
export interface IPlatformIdentity {
  /** Идентификатор клиента — привязать заказ, бонусы, историю. */
  bankUserId: string;
  /** Телефон цифрами, формат 77000000000. */
  phoneNumber: string;
  firstName: string;
  lastName: string;
  email?: string;
}

export interface IIdentityBridge {
  getIdentity(): Promise<IPlatformIdentity>;
}

/**
 * блокировка (холд) суммы под уже созданный заказ.
 *
 * Порядок именно такой: мини-апп сначала создаёт заказ и получает `orderId`, и
 * только потом банк вешает на него холд. Дальше банковский бэк с этим `holdId`
 * сам стучится к партнёру — мини-апп `holdId` никуда не передаёт, ему он нужен
 * только для логов и разбора инцидентов. Списание фактической суммы и возврат
 * остатка по завершении операции идут колбэками между партнёром и банком, мимо
 * мини-аппа: отдельного вызова «спиши» у нас нет.
 *
 * Обратный порядок (холд до заказа) обычно и предполагают на старте — если у
 * вашего партнёра он такой, это надо зафиксировать вопросом и поправить здесь
 * до того, как написан экран оплаты.
 */
export type PaymentHold =
  /** Сумма заблокирована; holdId — если платформа его отдаёт (логи, поддержка). */
  | { status: 'held'; holdId?: string }
  /** Банк отказал (нет средств, лимиты). reason — для экрана и логов. */
  | { status: 'declined'; reason: string }
  /** Пользователь закрыл нативный шит подтверждения. */
  | { status: 'cancelled' }
  /** Платформа не ответила за отведённое время. */
  | { status: 'timeout' };

export interface IPaymentHoldRequest {
  /** Заказ уже создан: холд вешается на него, с ним же банк уходит к партнёру. */
  orderId: number;
  totalAmount: number;
  /** Что показать в нативном шите подтверждения, если он есть. */
  description?: string;
}

export interface IPaymentBridge {
  /**
   * Если у платформы нет нативного шита (вариант «всё на бэке»), боевой
   * адаптер просто возвращает held — оркестрация на экране не меняется.
   */
  holdAmount(request: IPaymentHoldRequest): Promise<PaymentHold>;
}

/** геопозиция и разрешения. */
export type GeoResult =
  | { status: 'granted'; latitude: number; longitude: number }
  | { status: 'denied' }
  | { status: 'unavailable' };

export interface IGeoBridge {
  getLocation(): Promise<GeoResult>;
  /** Открыть системные настройки приложения — экран «дайте доступ к геопозиции». */
  openSettings(): Promise<void>;
}

/** действия пользователя (звонок, внешние ссылки). */
export interface IActionsBridge {
  makePhoneCall(number: string): Promise<void>;
  openURL(url: string): Promise<void>;
}

/** пуш о завершении длительной операции + deep-link обратно в мини-апп. */
export interface INotificationsBridge {
  /**
   * Подписать пользователя на пуш о завершении операции.
   *
   * `deepLink` — путь внутри мини-аппа, который должен открыться по тапу
   * (например `/pages/flow/result/index?orderId=42`). Передаётся явно, а не
   * зашит в платформе: иначе смена маршрута в мини-аппе требует релиза хоста.
   */
  requestCompletionPush(operationId: number, deepLink: string): Promise<{ granted: boolean }>;
}

/** скачивание и открытие файлов (квитанции, договоры). */
export interface IFilesBridge {
  downloadAndOpen(url: string): Promise<void>;
}

/**
 * точка на нативной платформенной карте.
 *
 * Обычно мост не нужен: карта делается нативным <map> внутри самого мини-аппа
 * (для этого в консоли mPaaS требуется `appxRouteFramework: YES`). Контракт
 * оставлен как стартовая точка на случай, когда своей карты не хватает —
 * например кластеризация на тысячах точек.
 */
export interface IMapPoint {
  code: string;
  label: string;
  latitude: number;
  longitude: number;
  /** Короткая подпись на маркере: статус, количество, цена. */
  badge?: string;
}
