import mockNotificationsBridge from './mockAdapter';
import type { INotificationsBridge } from '../types';

// Пока платформа не отдала мост — мок (см. types.ts, ).
const notificationsBridge: INotificationsBridge = mockNotificationsBridge;

export default notificationsBridge;
