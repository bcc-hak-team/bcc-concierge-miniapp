import { pushSettings } from '../../core/remote';
import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { store } from '../../core/store';
import { env } from '@shared/api/env';
import { themeCls } from '../../core/theme';

// M-08 управление подсказками, M-10 согласие/категории/частота, M-11 язык,
// G-06 переключатель live/demo. switch.onChange — без аргументов: значение берём из стора.

BccPage({
  data: {
    th: themeCls(),
    consent: false,
    hintsOn: true,
    travelOn: true,
    cashOn: true,
    limit: 2,
    shownWeek: 0,
    limitItems: [
      { id: 1, label: '1/нед' },
      { id: 2, label: '2/нед' },
      { id: 5, label: '5/нед' },
      { id: 0, label: 'Без лимита' }
    ],
    langIndex: 0,
    langItems: [
      { id: 0, label: 'Русский' },
      { id: 1, label: 'Қазақша' }
    ],
    hidden: [] as { key: string; label: string }[],
    live: false,
    liveHint: '',
    backend: true,
    backendHint: ''
  },

  onShow() {
    this.read();
  },

  read() {
    pushSettings(); // детектор на бэкенде решает по тем же настройкам
    const r = store.raw();
    const prefs = store.prefs();
    this.setData({
      consent: r.consent,
      hintsOn: r.hintsOn,
      travelOn: store.categoryOn('travel'),
      cashOn: store.categoryOn('cashgap'),
      limit: r.weeklyLimit,
      shownWeek: prefs.shownThisWeek,
      langIndex: r.lang === 'kk' ? 1 : 0,
      hidden: store.hiddenList(),
      backend: store.backend(),
      backendHint: env.conciergeApiUrl ? env.conciergeApiUrl.replace('https://', '') + ' · не ответил за ' + env.conciergeTimeoutMs / 1000 + ' с — данные телефона' : 'Адрес не задан (env.conciergeApiUrl)',
      live: r.live,
      liveHint: env.aiBaseUrl ? 'Бэкенд: ' + env.aiBaseUrl : 'Бэкенд не задан — при включении будет откат на правила с пометкой'
    });
  },

  onConsent() {
    store.setConsent(!store.raw().consent);
    this.read();
  },
  onHints() {
    store.setHints(!store.raw().hintsOn);
    this.read();
  },
  onTravel() {
    store.setCategory('travel', !store.categoryOn('travel'));
    this.read();
  },
  onCash() {
    store.setCategory('cashgap', !store.categoryOn('cashgap'));
    this.read();
  },
  onLimit(id: number) {
    store.setWeeklyLimit(id);
    this.read();
  },
  onClearShown() {
    store.clearShown();
    this.read();
    snackbar.showSuccess('Счётчик недели обнулён');
  },
  onLang(id: number) {
    store.setLang(id === 1 ? 'kk' : 'ru');
    this.read();
  },
  onUnhide(e: any) {
    store.unhide(e.currentTarget.dataset.key);
    this.read();
    snackbar.showSuccess('Карточка снова может появиться');
  },
  onBackend() {
    store.setBackend(!store.backend());
    this.read();
  },
  onLive() {
    store.setLive(!store.raw().live);
    this.read();
  },
  onFactory() {
    store.factoryReset();
    this.read();
    snackbar.showSuccess('Как при первом запуске: на главной спросим согласие');
  }
});
