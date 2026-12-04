import type { IIdentityBridge, IPlatformIdentity } from '../types';

// Мок для симулятора, где SDK нет: тот же тестовый пользователь, что отдаёт
// песочница, чтобы экраны выглядели одинаково в симуляторе и на телефоне.
const MOCK_IDENTITY: IPlatformIdentity = {
  bankUserId: 'sandbox-user-001',
  phoneNumber: '77000000000',
  firstName: 'Test',
  lastName: 'User',
  email: 'test.user@example.com'
};

const identityMockAdapter: IIdentityBridge = {
  getIdentity(): Promise<IPlatformIdentity> {
    return Promise.resolve({ ...MOCK_IDENTITY });
  }
};

export default identityMockAdapter;
