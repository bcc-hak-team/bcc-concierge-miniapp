import { platformSdk } from '../sdk';
import type { IIdentityBridge, IPlatformIdentity } from '../types';

// Клиент из SDK песочницы: вход через шторку супераппа, затем тестовый
// пользователь платформы.
const sdkIdentityBridge: IIdentityBridge = {
  async getIdentity(): Promise<IPlatformIdentity> {
    const user = await platformSdk.user();
    return {
      bankUserId: user.id,
      phoneNumber: user.phone.replace(/\D/g, ''),
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email
    };
  }
};

export default sdkIdentityBridge;
