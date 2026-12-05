import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { device, isCancelled } from '@shared/api/device';
import { plain } from '../../core/engine';
import { store } from '../../core/store';
import { shareLink } from '../../core/share';
import { themeCls } from '../../core/theme';

// I-02 · чек и квитанция по фото. OCR на телефоне нет: фото берём настоящее,
// позиции — демо-распознавание (в проде фото уходит vision-модели на бэкенде).

const ITEMS = [
  { id: 'i1', title: 'Бешбармак на двоих', price: 9800 },
  { id: 'i2', title: 'Лагман', price: 3400 },
  { id: 'i3', title: 'Самса × 3', price: 2700 },
  { id: 'i4', title: 'Чай с молоком, чайник', price: 1900 },
  { id: 'i5', title: 'Баурсаки', price: 1600 },
  { id: 'i6', title: 'Обслуживание 10%', price: 1940 }
];
const PEOPLE = [
  { id: 'me', name: 'Я' },
  { id: 'aset', name: 'Асет' },
  { id: 'dina', name: 'Динара' }
];
const BILL = [
  { label: 'Получатель', value: 'Астана ЕРЦ' },
  { label: 'Лицевой счёт', value: '•••• 4471' },
  { label: 'Период', value: 'ноябрь 2026' },
  { label: 'Свет', value: '8 900 ₸' },
  { label: 'Вода и отопление', value: '11 200 ₸' },
  { label: 'Вывоз мусора, лифт', value: '4 200 ₸' }
];

BccPage({
  timers: [] as any[],
  owners: {} as Record<string, Record<string, boolean>>,
  data: {
    th: themeCls(),
    modes: [
      { id: 0, label: 'Разделить счёт' },
      { id: 1, label: 'Квитанция' }
    ],
    mode: 0,
    stage: 'start' as 'start' | 'scan' | 'items' | 'done',
    photo: '',
    people: PEOPLE,
    items: [] as any[],
    shares: [] as any[],
    unassigned: '',
    bill: BILL,
    askOpen: false,
    askTitle: '',
    askText: '',
    doneTitle: '',
    doneText: ''
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  onMode(id: number) {
    this.setData({ mode: id, stage: 'start', photo: '' });
  },
  async onShoot() {
    let photo = '';
    try {
      photo = await device.pickPhoto();
    } catch (e) {
      // Отмена выбора — остаёмся на старте, счёт не показываем.
      if (isCancelled(e)) return;
      console.warn('[receipt] фото недоступно, демо-чек', e);
    }
    this.setData({ stage: 'scan', photo });
    this.timers.push(setTimeout(() => this.recognized(), 1800));
  },
  recognized() {
    // Предзаполнение: бешбармак на двоих — я и Асет, остальное без хозяина.
    this.owners = { i1: { me: true, aset: true }, i4: { me: true, aset: true, dina: true }, i6: { me: true, aset: true, dina: true } };
    this.setData({ stage: 'items' });
    this.render();
  },
  render() {
    const sums: Record<string, number> = { me: 0, aset: 0, dina: 0 };
    const free: string[] = [];
    ITEMS.forEach((it) => {
      const o = this.owners[it.id] || {};
      const who = Object.keys(o).filter((k) => o[k]);
      if (!who.length) free.push(it.title);
      who.forEach((w) => (sums[w] += it.price / who.length));
    });
    const total = ITEMS.reduce((s, i) => s + i.price, 0);
    this.setData({
      items: ITEMS.map((it) => ({ id: it.id, title: it.title, priceText: plain(it.price), owners: this.owners[it.id] || {} })),
      shares: PEOPLE.map((p) => ({ id: p.id, name: p.name, me: p.id === 'me', sumText: plain(Math.round(sums[p.id])), pct: Math.round((sums[p.id] / total) * 100) })),
      unassigned: free.join(', ')
    });
  },
  onAssign(e: any) {
    const { item, person } = e.currentTarget.dataset;
    const o = this.owners[item] || {};
    o[person] = !o[person];
    this.owners[item] = o;
    this.render();
  },
  onSubmit() {
    if (this.data.mode === 0) {
      const others = this.data.shares.filter((s: any) => !s.me).map((s: any) => s.name + ' ' + s.sumText);
      this.setData({ askOpen: true, askTitle: 'Отправить запросы?', askText: others.join(' · ') + '. Они оплатят по ссылке, приложение не нужно.' });
    } else {
      this.setData({ askOpen: true, askTitle: 'Оплатить 24 300 ₸?', askText: 'Астана ЕРЦ, лицевой счёт •••• 4471, ноябрь 2026.' });
    }
  },
  onNo() {
    this.setData({ askOpen: false });
  },
  async onYes() {
    this.setData({ askOpen: false });
    if (this.data.mode === 0) {
      const r = await shareLink('Счёт из «Тюбетейки»', 'Скинь за ужин по ссылке 🙌', 'https://bcc-hak-team.github.io/bcc-ai-concierge/');
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Счёт разделён по чеку', lines: this.data.shares.map((s: any) => s.name + ' — ' + s.sumText), amount: 0 });
      this.setData({ stage: 'done', doneTitle: 'Запросы отправлены', doneText: r === 'copied' ? 'Ссылка скопирована — вставьте в чат с друзьями' : 'Деньги придут на карту, как только друзья оплатят' });
    } else {
      store.addHistory({ mode: 'b2c', kind: 'done', title: 'Квитанция ЕРЦ по фото', lines: BILL.map((b) => b.label + ': ' + b.value), amount: 24300 });
      this.setData({ stage: 'done', doneTitle: 'Оплачено (демо)', doneText: 'Квитанция сохранена. Предложу автоплатёж в «Привычках».' });
    }
  },
  onAgain() {
    this.setData({ stage: 'start', photo: '' });
  }
});
