import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { store } from '../../core/store';
import { themeCls } from '../../core/theme';

// Онбординг при первом запуске: 8 слайдов по фичам, последний — согласие (M-10).
// Повторить — «Демо ▾» → «🎓 Знакомство» на главной.

const TOTAL = 8;

BccPage({
  finished: false,
  data: {
    th: themeCls(),
    current: 0,
    total: TOTAL,
    dots: [0, 1, 2, 3, 4, 5, 6, 7],
    swiperH: 520,
    more: [
      { id: 'toy', icon: 'gift', title: 'Той-касса' },
      { id: 'family', icon: 'kid', title: 'Семья' },
      { id: 'guard', icon: 'shield', title: 'Антифрод (сам)' },
      { id: 'afford', icon: 'car-1', title: 'Потяну ли?' },
      { id: 'receipt', icon: 'receipt', title: 'Чек по фото' },
      { id: 'biz', icon: 'shop', title: 'Бизнес' }
    ]
  },
  onLoad() {
    try {
      const h = my.getSystemInfoSync().windowHeight;
      // минус шапка страницы, верхняя строка и низ с кнопкой
      if (h) this.setData({ swiperH: Math.max(420, h - 260) });
    } catch (e) {
      /* оставляем 520 */
    }
  },
  onUnload() {
    // Ушли «назад» — не показываем снова; согласие спросит главная.
    if (!this.finished) store.setOnboarded(true);
  },
  onChange(e: any) {
    this.setData({ current: e.detail.current });
  },
  onNext() {
    this.setData({ current: Math.min(TOTAL - 1, this.data.current + 1) });
  },
  onSkip() {
    this.setData({ current: TOTAL - 1 });
  },
  finish(consent: boolean) {
    this.finished = true;
    store.setOnboarded(true);
    store.setConsent(consent);
    my.navigateBack();
  },
  onAllow() {
    this.finish(true);
  },
  onLater() {
    this.finish(false);
  }
});
