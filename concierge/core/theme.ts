// Класс темы для корня экрана консьержа: cx--dark включает тёмные значения
// вторичного текста и поверхностей (см. core/ui.less). Значения — токены ДС.
import { isDark } from '@shared/api/theme';

export function themeCls(): string {
  try {
    return isDark() ? 'cx--dark' : '';
  } catch (e) {
    return '';
  }
}
