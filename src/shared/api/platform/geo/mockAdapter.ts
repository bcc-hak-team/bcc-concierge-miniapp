import { bridgeStub } from '../bridgeStub';
import { readScenarios } from '../bridgeScenarios';
import type { GeoResult, IGeoBridge } from '../types';

// Позиция «пользователя» для моков — чтобы дистанции в списках считались
// правдоподобно. Алматы; если нативный <map> не отдаёт тайлы по региону,
// координаты приходится подменять на те, где тайлы есть.
const MOCK_LOCATION = { latitude: 43.2371, longitude: 76.9456 };

// Исход управляется сценарием с экрана «Мосты платформы».
const mockGeoBridge: IGeoBridge = {
  async getLocation(): Promise<GeoResult> {
    const scenario = readScenarios().geo;

    if (scenario === 'denied') return { status: 'denied' };
    if (scenario === 'unavailable') return { status: 'unavailable' };

    return { status: 'granted', ...MOCK_LOCATION };
  },

  async openSettings() {
    await bridgeStub('Мост гео (заглушка)', 'Платформа откроет системные настройки приложения');
  }
};

export default mockGeoBridge;
