import mockFilesBridge from './mockAdapter';
import type { IFilesBridge } from '../types';

// Пока платформа не отдала мост — мок. Интеграция: боевой адаптер рядом
// (nativeAdapter.ts) и замена одной строки.
const filesBridge: IFilesBridge = mockFilesBridge;

export default filesBridge;
