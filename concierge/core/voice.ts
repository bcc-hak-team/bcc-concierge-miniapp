import { device } from '@shared/api/device';
import { transcribeAudio } from './backend';

/** Записывает до 15 секунд, распознаёт аудио сервером и возвращает черновик. */
export async function captureVoice(): Promise<string> {
  const recording = await device.record(15);
  if (!recording.path) throw new Error('Не удалось сохранить запись. Попробуйте ещё раз.');
  return transcribeAudio(recording.path);
}
