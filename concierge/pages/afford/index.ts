import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain, signed } from '../../core/engine';
import { store } from '../../core/store';
import { themeCls } from '../../core/theme';
import { affordRemote } from '../../core/remote';

// I-13 · «Потяну ли машину?»: бюджет на 24 месяца по (синтетическим) реальным тратам,
// взнос и срок — ползунками. Не скоринг и не оферта: подсказка для решения.

const INCOME = 890000;
const SPEND = [
  { id: 'rent', label: 'Аренда квартиры', v: 280000 },
  { id: 'food', label: 'Продукты и кафе', v: 165000 },
  { id: 'kids', label: 'Дети и школа', v: 90000 },
  { id: 'trans', label: 'Транспорт', v: 45000 },
  { id: 'other', label: 'Прочее (среднее)', v: 70000 }
];
const SAVINGS = 1845300;
const RATE = 0.19; // годовая ставка автокредита в демо
const CAR_COST = 45000; // бензин, страховка, обслуживание в месяц

function annuity(sum: number, months: number): number {
  const r = RATE / 12;
  return Math.round((sum * r) / (1 - Math.pow(1 + r, -months)));
}

const ZONE_TONE: Record<string, string> = { green: 'ok', yellow: 'warn', red: 'bad' };
const ZONE_TITLE: Record<string, string> = { green: 'Потянете с запасом', yellow: 'На грани', red: 'Рискованно' };

BccPage({
  timer: null as any,
  seq: 0,
  data: {
    verdictSrc: 'телефон',
    th: themeCls(),
    price: 12000000,
    down: 20,
    term: 48,
    verdict: '',
    verdictSub: '',
    tone: 'ok',
    paymentText: '',
    freeText: '',
    loadPct: 0,
    minText: '',
    months: [] as any[],
    budget: [] as any[],
    altText: ''
  },
  onLoad() {
    this.calc();
  },
  calc() {
    const { price, down, term } = this.data;
    const downSum = Math.round((price * down) / 100);
    const pay = annuity(price - downSum, term);
    const spend = SPEND.reduce((s, x) => s + x.v, 0);
    const free = INCOME - spend - pay - CAR_COST;
    const load = Math.round(((pay + CAR_COST) / INCOME) * 100);
    let cushion = SAVINGS - downSum;
    let min = cushion;
    let negAt = 0;
    const raw: number[] = [];
    for (let m = 1; m <= 24; m++) {
      cushion += free - (m % 6 === 0 ? 120000 : 0); // раз в полгода — крупная трата
      raw.push(cushion);
      if (cushion < min) min = cushion;
      if (cushion < 0 && !negAt) negAt = m;
    }
    const max = Math.max.apply(null, raw.map((v) => Math.abs(v)).concat([1]));
    let verdict = 'Потянете с запасом';
    let sub = 'Платёж ' + load + '% дохода, подушка растёт.';
    let tone = 'ok';
    if (negAt) {
      verdict = 'Рискованно';
      sub = 'Подушка уйдёт в минус на ' + negAt + '-м месяце. Увеличьте взнос или срок.';
      tone = 'bad';
    } else if (load > 40 || free < 50000) {
      verdict = 'На грани';
      sub = 'Нагрузка ' + load + '%: любая крупная трата ударит по бюджету.';
      tone = 'warn';
    }
    const monthsToSave = free + pay > 0 ? Math.ceil((price - SAVINGS) / (free + pay)) : 0;
    this.setData({
      verdict,
      verdictSub: sub,
      tone,
      paymentText: plain(pay),
      freeText: signed(free),
      loadPct: load,
      minText: signed(min),
      months: raw.map((v, i) => ({ id: i, h: Math.max(4, Math.round((Math.abs(v) / max) * 100)), neg: v < 0 })),
      budget: [{ id: 'inc', label: 'Доход (зарплата)', text: '+' + plain(INCOME), plus: true }]
        .concat(SPEND.map((s) => ({ id: s.id, label: s.label, text: '−' + plain(s.v), plus: false })))
        .concat([
          { id: 'car', label: 'Содержание авто', text: '−' + plain(CAR_COST), plus: false },
          { id: 'pay', label: 'Платёж по кредиту', text: '−' + plain(pay), plus: false }
        ]),
      verdictSrc: 'телефон',
      altText: monthsToSave > 0 ? 'Без кредита: откладывая ' + plain(Math.max(0, free + pay)) + ' в месяц, накопите за ~' + monthsToSave + ' мес. и сэкономите на процентах ' + plain(Math.max(0, pay * term - (price - downSum))) + '.' : 'Накоплений уже хватает на покупку без кредита.'
    });
    this.askBackend(price, downSum, term);
  },
  // Вердикт по реальным тратам клиента — с бэкенда; ползунки дёргают часто, ждём паузу.
  askBackend(price: number, downSum: number, term: number) {
    clearTimeout(this.timer);
    const seq = ++this.seq;
    this.timer = setTimeout(() => {
      affordRemote('Машина', price, downSum, term).then((r) => {
        if (!r || seq !== this.seq) return;
        this.setData({ verdict: ZONE_TITLE[r.zone] || this.data.verdict, verdictSub: r.verdict, tone: ZONE_TONE[r.zone] || this.data.tone, verdictSrc: 'бэкенд' });
      });
    }, 400);
  },
  onUnload() {
    clearTimeout(this.timer);
  },
  onPrice(v: number) { this.setData({ price: v || 0 }); this.calc(); },
  onDown(v: number) { this.setData({ down: v || 0 }); this.calc(); },
  onTerm(v: number) { this.setData({ term: v || 12 }); this.calc(); },
  onGoal() {
    store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Цель: машина ' + plain(this.data.price), lines: ['Копилка «Машина» создана', 'взнос ' + this.data.down + '%, срок ' + this.data.term + ' мес'], amount: 0 });
    snackbar.showSuccess('Копилка «Машина» создана — в «Целях»');
    my.navigateTo({ url: '/concierge/pages/money/index?goal=car' });
  }
});
