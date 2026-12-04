import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { device } from '@shared/api/device';

// Анкета в три шага (stepper-3-0): о себе → работа → согласие.
// - Маски (телефон, ИИН, дата, сумма) отдают сырые цифры — их и храним.
// - Ошибка поля видна, когда человек ушёл с него (onBlur) или нажал «Дальше».
// - «Дальше» проверяет только поля своего шага.
// - Черновик — в хранилище телефона, переживает перезапуск.
// Сумму и срок передаёт калькулятор: /tools/examples/form/index?amount=…&months=…

interface Form {
  name: string;
  phone: string;
  iin: string;
  /** ДДММГГГГ — сырые цифры из input-date. */
  birth: string;
  job: string;
  city: string;
  income: number;
  consent: boolean;
}
type Field = keyof Form;
type Errors = Partial<Record<Field, string>>;
type Caption = { leftPart: string; type: 'default' | 'error'; isRender: boolean };

const DRAFT_KEY = 'example-loan-application';
const EMPTY: Form = { name: '', phone: '', iin: '', birth: '', job: 'hired', city: '', income: 0, consent: false };
const STEP_FIELDS: Field[][] = [['name', 'phone', 'iin', 'birth'], ['job', 'city', 'income'], ['consent']];
const STEP_TITLES = ['О себе', 'Работа', 'Согласие'];
const JOBS = [
  { name: 'hired', value: 'hired', label: 'По найму', hint: 'Есть трудовой договор' },
  { name: 'self', value: 'self', label: 'ИП или самозанятый' },
  { name: 'retired', value: 'retired', label: 'Пенсионер' }
];
const CITIES = ['Алматы', 'Астана', 'Шымкент', 'Караганда', 'Актобе', 'Павлодар', 'Усть-Каменогорск', 'Атырау'];

const money = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Возраст по ДДММГГГГ; NaN, если дата не настоящая. */
function age(ddmmyyyy: string): number {
  if (ddmmyyyy.length !== 8) return NaN;
  const d = Number(ddmmyyyy.slice(0, 2));
  const m = Number(ddmmyyyy.slice(2, 4));
  const y = Number(ddmmyyyy.slice(4));
  const birth = new Date(y, m - 1, d);
  if (birth.getDate() !== d || birth.getMonth() !== m - 1) return NaN;
  const now = new Date();
  let a = now.getFullYear() - y;
  if (now.getMonth() < m - 1 || (now.getMonth() === m - 1 && now.getDate() < d)) a--;
  return a;
}

function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.name.trim().split(/\s+/).length < 2) e.name = 'Фамилия и имя через пробел';
  if (f.phone.length !== 10) e.phone = 'Номер из 10 цифр после +7';
  if (!/^\d{12}$/.test(f.iin)) e.iin = 'ИИН — 12 цифр';
  const a = age(f.birth);
  if (isNaN(a)) e.birth = 'Дата в формате ДД.ММ.ГГГГ';
  else if (a < 21) e.birth = 'Кредит — с 21 года';
  if (!f.city) e.city = 'Выберите город';
  if (f.income < 85000) e.income = 'Минимальный доход — 85 000 ₸';
  if (!f.consent) e.consent = 'Нужно согласие';
  return e;
}

const caption = (error?: string, hint = ''): Caption[] | null =>
  error ? [{ leftPart: error, type: 'error', isRender: true }] : hint ? [{ leftPart: hint, type: 'default', isRender: true }] : null;

BccPage({
  data: {
    step: 0,
    steps: STEP_TITLES.map((title, i) => ({ title, state: i === 0 ? 'active' : 'static' })),
    form: { ...EMPTY } as Form,
    touched: {} as Partial<Record<Field, boolean>>,
    errors: {} as Errors,
    captions: {} as Partial<Record<Field, Caption[] | null>>,
    jobs: JOBS,
    jobText: '',
    cities: CITIES.map((c, i) => ({ id: String(i), label: c, value: c, isSelected: false })),
    cityText: '',
    amount: 1000000,
    amountText: money(1000000),
    months: 24,
    sending: false,
    done: false
  },

  onLoad(query: { amount?: string; months?: string }) {
    const amount = Number(query.amount) || this.data.amount;
    const months = Number(query.months) || this.data.months;
    const draft = device.load<Form>(DRAFT_KEY);
    this.setData({ amount, amountText: money(amount), months });
    this.update(draft ? { ...EMPTY, ...draft, consent: false } : { ...EMPTY }, {});
  },

  update(form: Form, nextTouched?: Partial<Record<Field, boolean>>) {
    const touched = nextTouched || this.data.touched;
    const all = validate(form);
    const shown: Errors = {};
    (Object.keys(all) as Field[]).forEach((k) => {
      if (touched[k]) shown[k] = all[k];
    });
    const job = JOBS.find((j) => j.value === form.job);
    this.setData({
      form,
      touched,
      errors: shown,
      captions: {
        name: caption(shown.name),
        phone: caption(shown.phone),
        iin: caption(shown.iin, 'Есть в удостоверении личности'),
        birth: caption(shown.birth),
        income: caption(shown.income, 'После вычета налогов')
      },
      jobText: job ? job.label : '',
      cityText: form.city,
      cities: CITIES.map((c, i) => ({ id: String(i), label: c, value: c, isSelected: c === form.city }))
    });
    device.save(DRAFT_KEY, form);
  },

  set<K extends Field>(field: K, value: Form[K]) {
    this.update({ ...this.data.form, [field]: value });
  },
  touch(field: Field) {
    this.update(this.data.form, { ...this.data.touched, [field]: true });
  },

  onName(v: string) { this.set('name', v); },
  onPhone(v: string) { this.set('phone', v); },
  onIin(v: string) { this.set('iin', v); },
  onBirth(v: string) { this.set('birth', v); },
  onIncome(v: number) { this.set('income', v || 0); },
  onJob(v: string) { this.set('job', v); },
  onBlurName() { this.touch('name'); },
  onBlurPhone() { this.touch('phone'); },
  onBlurIin() { this.touch('iin'); },
  onBlurBirth() { this.touch('birth'); },
  onBlurIncome() { this.touch('income'); },

  /** select отдаёт весь список с флагами isSelected. */
  onCity(options: Array<{ value: string; isSelected: boolean }>) {
    const picked = options.find((o) => o.isSelected);
    this.update({ ...this.data.form, city: picked ? picked.value : '' }, { ...this.data.touched, city: true });
  },

  // checkbox.onChange отдаёт событие тапа — новое значение считаем сами.
  onConsent() {
    this.update({ ...this.data.form, consent: !this.data.form.consent }, { ...this.data.touched, consent: true });
  },

  goTo(step: number) {
    this.setData({
      step,
      steps: STEP_TITLES.map((title, i) => ({ title, state: i < step ? 'completed' : i === step ? 'active' : 'static' }))
    });
  },

  onBack() {
    if (this.data.step > 0) this.goTo(this.data.step - 1);
  },

  async onNext() {
    const fields = STEP_FIELDS[this.data.step];
    const touched = { ...this.data.touched };
    fields.forEach((f) => (touched[f] = true));
    this.update(this.data.form, touched);
    const errors = validate(this.data.form);
    if (fields.some((f) => errors[f])) return; // ошибки уже подсвечены под полями

    if (this.data.step < 2) return this.goTo(this.data.step + 1);

    this.setData({ sending: true });
    // Здесь — запрос к вашему бэкенду (скилл bcc-state). Персональные данные — только по HTTPS.
    await new Promise<void>((r) => setTimeout(r, 1200));
    device.save(DRAFT_KEY, null);
    this.setData({ sending: false, done: true });
  },

  onDone() {
    this.setData({ done: false });
    my.navigateBack();
  }
});
