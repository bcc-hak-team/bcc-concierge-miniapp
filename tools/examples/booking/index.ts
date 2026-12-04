import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';

// Бронь: календарь (date-picker в шторке, только будущие 30 дней) → время
// (chip-group, занятые слоты disabled) → гости (segment-control) → зона
// (radiogroup) → опции (switch, input-text) → итог в modal → подтверждение.

type Chip = { text: string; index: number; active: boolean; disabled: boolean };

const TIMES = ['12:00', '13:00', '14:00', '18:00', '19:00', '20:00', '21:00'];
const ZONES = [
  { name: 'hall', value: 'hall', label: 'Зал', hint: 'Рядом с баром' },
  { name: 'terrace', value: 'terrace', label: 'Терраса', hint: 'Открыта до 22:00' },
  { name: 'window', value: 'window', label: 'У окна', hint: 'Столики на двоих' }
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Занятые слоты «приходят с бэкенда»: здесь — детерминированно от даты. */
function busySlots(date: string): number[] {
  const seed = date.split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  return [seed % TIMES.length, (seed + 3) % TIMES.length];
}

function slotChips(date: string, selected: number): Chip[] {
  const busy = date ? busySlots(date) : [];
  return TIMES.map((t, i) => ({ text: t, index: i, active: i === selected, disabled: !date || busy.indexOf(i) >= 0 }));
}

BccPage({
  data: {
    minDate: iso(new Date()),
    maxDate: iso(new Date(Date.now() + 30 * 24 * 3600 * 1000)),
    date: '',
    slots: slotChips('', -1),
    slot: -1,
    slotText: '',
    guestItems: [
      { id: 0, label: '1' },
      { id: 1, label: '2' },
      { id: 2, label: '3' },
      { id: 3, label: '4' },
      { id: 4, label: '5+' }
    ],
    guests: 1,
    zones: ZONES,
    zone: 'hall',
    zoneText: 'Зал',
    remind: true,
    comment: '',
    reviewing: false,
    sending: false,
    done: false
  },

  /** date-picker отдаёт { inputName, inputValue }, inputValue — «ДД.ММ.ГГГГ». */
  onDate(e: { inputValue: string }) {
    const date = e.inputValue || '';
    // Новая дата — время выбираем заново: занятые слоты другие.
    this.setData({ date, slot: -1, slotText: '', slots: slotChips(date, -1) });
  },

  onSlot(index: number) {
    const chip = this.data.slots[index];
    if (!chip || chip.disabled) return;
    this.setData({ slot: index, slotText: TIMES[index], slots: slotChips(this.data.date, index) });
  },

  onGuests(id: number) {
    this.setData({ guests: id });
  },

  onZone(value: string) {
    const z = ZONES.find((x) => x.value === value);
    this.setData({ zone: value, zoneText: z ? z.label : '' });
  },

  // У switch onChange без аргументов: новое значение считаем сами.
  onRemind() {
    this.setData({ remind: !this.data.remind });
  },

  onComment(value: string) {
    this.setData({ comment: value });
  },

  onReview() {
    this.setData({ reviewing: true });
  },

  onCloseReview() {
    this.setData({ reviewing: false });
  },

  async onConfirm() {
    this.setData({ reviewing: false, sending: true });
    // Здесь — запрос к вашему бэкенду брони (скилл bcc-state).
    await new Promise<void>((r) => setTimeout(r, 1000));
    this.setData({ sending: false, done: true });
  },

  onCloseDone() {
    this.setData({ done: false });
  }
});
