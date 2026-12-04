import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';

// Калькулятор: сумма (input-slider), срок (segment-control), опции (switch) →
// платёж пересчитывается на каждое изменение одной функцией calc(). График —
// в bottom-sheet с двумя высотами. «Оформить» ведёт на анкету с суммой и сроком.

type Sheet = { open(): Promise<void>; close(): Promise<void> };

const TERMS = [6, 12, 24, 36, 60];
const BASE_RATE = 0.21;
const INCOME = 400000;

const money = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const pct = (r: number) => `${(r * 100).toFixed(1).replace('.', ',').replace(',0', '')}%`;

/** Аннуитет: одинаковый платёж каждый месяц. */
function annuity(amount: number, yearRate: number, months: number): number {
  const m = yearRate / 12;
  return (amount * m) / (1 - Math.pow(1 + m, -months));
}

const MONTHS_RU = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

BccPage({
  sheet: null as Sheet | null,

  data: {
    amount: 1000000,
    termItems: TERMS.map((t, i) => ({ id: i, label: t < 12 ? `${t} мес` : `${t / 12} ${t === 12 ? 'год' : t < 60 ? 'года' : 'лет'}` })),
    term: 2,
    months: TERMS[2],
    insurance: true,
    salary: false,
    paymentText: '',
    rateText: '',
    overpayText: '',
    tooHigh: false,
    schedule: [] as Array<{ n: number; title: string; caption: string; paymentText: string }>
  },

  onLoad() {
    this.calc();
  },

  calc() {
    const months = TERMS[this.data.term];
    const rate = BASE_RATE - (this.data.insurance ? 0.02 : 0) - (this.data.salary ? 0.01 : 0);
    const payment = annuity(this.data.amount, rate, months);

    // График: проценты на остаток, остальное — в тело долга.
    const schedule = [];
    let rest = this.data.amount;
    const start = new Date();
    for (let n = 1; n <= months; n++) {
      const interest = (rest * rate) / 12;
      rest = Math.max(0, rest - (payment - interest));
      const d = new Date(start.getFullYear(), start.getMonth() + n, 1);
      schedule.push({
        n,
        title: `${n}. ${MONTHS_RU[d.getMonth()]} ${d.getFullYear()}`,
        caption: `Проценты ${money(interest)} ₸ · остаток ${money(rest)} ₸`,
        paymentText: money(payment)
      });
    }

    this.setData({
      months,
      paymentText: money(payment),
      rateText: pct(rate),
      overpayText: money(payment * months - this.data.amount),
      tooHigh: payment > INCOME / 2,
      schedule
    });
  },

  onAmount(value: number) {
    this.setData({ amount: value || 0 });
    this.calc();
  },
  onTerm(id: number) {
    this.setData({ term: id });
    this.calc();
  },
  // switch.onChange без аргументов
  onInsurance() {
    this.setData({ insurance: !this.data.insurance });
    this.calc();
  },
  onSalary() {
    this.setData({ salary: !this.data.salary });
    this.calc();
  },

  setSheetRef(ref: Sheet) {
    this.sheet = ref;
  },
  onSchedule() {
    if (this.sheet) this.sheet.open();
  },

  onApply() {
    my.navigateTo({ url: `/tools/examples/form/index?amount=${this.data.amount}&months=${this.data.months}` });
  }
});
