import { bridgeStub } from '../bridgeStub';
import type { INotificationsBridge } from '../types';

// Мок всегда «подписал» — реальный пуш присылает платформа.
const mockNotificationsBridge: INotificationsBridge = {
  async requestCompletionPush(operationId: number, deepLink: string) {
    await bridgeStub(
      'Мост пушей (заглушка)',
      `Платформа пришлёт пуш о завершении операции ${operationId}\nDeep-link: ${deepLink}`
    );
    return { granted: true };
  }
};

export default mockNotificationsBridge;
