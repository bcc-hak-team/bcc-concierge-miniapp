import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain, dayMonth, addDays } from '../../core/engine';
import { store } from '../../core/store';
import { themeCls } from '../../core/theme';

// I-15 агент продавца (выручка, повтор заказа, должники, факторинг),
// S-06 свободный остаток (доступная часть, срок, доход; размещение — отдельное подтверждение),
// I-16 агент к агенту — заскриптованные переговоры, итог подписывает человек.

const DUTIES = [
  { id: 'd1', days: 2, title: 'Аренда 3 точек', amount: 950000 },
  { id: 'd2', days: 5, title: 'Зарплата', amount: 1600000 },
  { id: 'd3', days: 6, title: 'Налоги и соцплатежи', amount: 410000 },
  { id: 'd4', days: 9, title: 'Поставщики (график)', amount: 2900000 },
  { id: 'd5', days: 12, title: 'Лизинг кофемашин', amount: 340000 },
  { id: 'd6', days: 14, title: 'Резерв на 5 дней работы', amount: 2000000 }
];
const STAGES = ['Мягко', 'Напомнить', 'Письмо'];
const CREDIT_LIMIT = 3000000;
const CREDIT_RATE = 0.18;

function monthlyPayment(amount: number, months: number): number {
  const rate = CREDIT_RATE / 12;
  return Math.round((amount * rate / (1 - Math.pow(1 + rate, -months))) / 100) * 100;
}
const NEGO = [
  { me: true, who: 'Агент Coffee Point', text: 'Здравствуйте! Берём 120 кг на январь. Последние 6 поставок оплачены вовремя. Готовы на предоплату 30% за цену ниже 640 000 ₸.' },
  { me: false, who: 'Агент Roasters KZ', text: 'Спасибо. Можем 620 000 ₸ при отгрузке до 5 января.' },
  { me: true, who: 'Агент Coffee Point', text: 'В январе у вас спад заказов — видим по открытым ценам. 590 000 ₸, и фиксируем объём на 3 месяца.' },
  { me: false, who: 'Агент Roasters KZ', text: 'Фиксация на 3 месяца интересна. 598 000 ₸, оплата через 10 дней после отгрузки.' },
  { me: true, who: 'Агент Coffee Point', text: 'Принято в рамках лимита владельца. Отправляю на подпись человеку.' }
];

BccPage({
  timers: [] as any[],
  pending: '',
  debtors: [
    { id: 'x1', name: 'ТОО «Офис Плюс» (кофе-брейки)', amount: 240000, days: 12, stage: 1 },
    { id: 'x2', name: 'Кейтеринг «Достар»', amount: 185000, days: 5, stage: 0 },
    { id: 'x3', name: 'Коворкинг Hub', amount: 96000, days: 21, stage: 2 }
  ],
  data: {
    th: themeCls(),
    tab: 0,
    tabs: [
      { id: 0, label: 'Продажи' },
      { id: 1, label: 'Остаток' },
      { id: 2, label: 'Финансирование' },
      { id: 3, label: 'Агент ⇄ агент' }
    ],
    revenueText: '0 ₸',
    hours: [] as any[],
    reordered: false,
    stages: STAGES,
    debtors: [] as any[],
    factoringText: '',
    factoringFee: '',
    busyPct: 0,
    freePct: 0,
    busyText: '',
    freeText: '',
    incomeText: '',
    creditAmount: 1000000,
    creditAmountText: plain(1000000),
    creditProgress: 33,
    creditTerm: 12,
    creditMonths: [] as { id: number; label: string; active: boolean }[],
    creditPaymentText: plain(monthlyPayment(1000000, 12)),
    creditInterestText: plain(monthlyPayment(1000000, 12) * 12 - 1000000),
    creditRequested: false,
    duties: [] as any[],
    placed: false,
    returnDate: '',
    nego: [] as any[],
    negoTyping: false,
    deal: false,
    dealOk: false,
    askOpen: false,
    askTitle: '',
    askText: ''
  },
  onLoad(q: any) {
    if (q && q.tab === 'surplus') this.setData({ tab: 1 });
    if (q && q.tab === 'nego') this.setData({ tab: 3 });
    if (q && q.tab === 'finance') this.setData({ tab: 2 });
    const hours = [12, 34, 58, 72, 40, 28, 46, 80, 64, 30, 18].map((h, i) => ({ id: i, h, label: String(8 + i) }));
    const busy = DUTIES.reduce((s, d) => s + d.amount, 0);
    const free = 15000000 - busy;
    const income = Math.round((free * 0.132 * 14) / 365);
    const unpaid = this.debtors.reduce((s, d) => s + d.amount, 0) + 890000;
    this.setData({
      hours,
      busyPct: Math.round((busy / 15000000) * 100),
      freePct: Math.round((free / 15000000) * 100),
      busyText: plain(busy),
      freeText: plain(free),
      incomeText: plain(income),
      creditAmountText: plain(1000000),
      creditPaymentText: plain(monthlyPayment(1000000, 12)),
      creditInterestText: plain(monthlyPayment(1000000, 12) * 12 - 1000000),
      creditMonths: [6, 12, 24].map((months) => ({ id: months, label: months + ' мес.', active: months === 12 })),
      returnDate: dayMonth(addDays(new Date(), 14)),
      duties: DUTIES.map((d) => ({ id: d.id, date: dayMonth(addDays(new Date(), d.days)), title: d.title, amountText: plain(d.amount) })),
      factoringText: plain(Math.round(unpaid * 0.85)),
      factoringFee: plain(Math.round(unpaid * 0.85 * 0.015))
    });
    this.renderDebtors();
    this.countUp(1247500);
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  countUp(target: number) {
    for (let i = 1; i <= 20; i++) {
      const k = 1 - Math.pow(1 - i / 20, 3);
      this.timers.push(setTimeout(() => this.setData({ revenueText: plain(Math.round(target * k)) }), i * 45));
    }
  },
  renderDebtors() {
    this.setData({ debtors: this.debtors.map((d) => ({ ...d, amountText: plain(d.amount) })) });
  },
  onTab(id: number) {
    this.setData({ tab: id });
  },
  updateCredit(amount: number, months: number) {
    const payment = monthlyPayment(amount, months);
    this.setData({
      creditAmount: amount,
      creditAmountText: plain(amount),
      creditRequested: false,
      creditProgress: Math.round((amount / CREDIT_LIMIT) * 100),
      creditTerm: months,
      creditPaymentText: plain(payment),
      creditInterestText: plain(payment * months - amount),
      creditMonths: [6, 12, 24].map((term) => ({ id: term, label: term + ' мес.', active: term === months }))
    });
  },
  onCreditLess() {
    this.updateCredit(Math.max(500000, this.data.creditAmount - 500000), this.data.creditTerm);
  },
  onCreditMore() {
    this.updateCredit(Math.min(CREDIT_LIMIT, this.data.creditAmount + 500000), this.data.creditTerm);
  },
  onCreditTerm(e: any) {
    this.updateCredit(this.data.creditAmount, Number(e.currentTarget.dataset.id));
  },
  onCreditRequest() {
    if (this.data.creditRequested) return;
    this.setData({ creditRequested: true });
    store.addHistory({ mode: 'b2b', kind: 'agent', title: 'Черновик расчёта бизнес-кредита', lines: [this.data.creditAmountText + ' на ' + this.data.creditTerm + ' мес.', 'платёж ' + this.data.creditPaymentText, 'демо-заявка не отправлена в банк'], amount: this.data.creditAmount });
    snackbar.showSuccess('Черновик сохранён на устройстве · в банк не отправляли');
  },
  ask(key: string, title: string, text: string) {
    this.pending = key;
    this.setData({ askOpen: true, askTitle: title, askText: text });
  },
  onAskNo() {
    this.setData({ askOpen: false });
  },
  onAskYes() {
    this.setData({ askOpen: false });
    if (this.pending === 'reorder') {
      this.setData({ reordered: true });
      store.addHistory({ mode: 'b2b', kind: 'done', title: 'Повтор заказа зерна', lines: ['Coffee Roasters KZ'], amount: 640000 });
      snackbar.showSuccess('Заказ отправлен, оплата по счёту');
    }
    if (this.pending === 'place') {
      this.setData({ placed: true });
      store.addHistory({ mode: 'b2b', kind: 'done', title: 'Размещение свободного остатка', lines: [this.data.freeText + ' на 14 дней', 'доход ' + this.data.incomeText], amount: 0 });
      snackbar.showSuccess('Размещено. Вернётся ' + this.data.returnDate);
    }
    if (this.pending === 'deal') {
      this.setData({ dealOk: true });
      store.addHistory({ mode: 'b2b', kind: 'agent', title: 'Сделка с Roasters KZ', lines: ['598 000 ₸ вместо 640 000 ₸'], amount: 0 });
      snackbar.showSuccess('Сделка подтверждена');
    }
  },
  onReorder() {
    this.ask('reorder', 'Повторить заказ на 640 000 ₸?', 'Coffee Roasters KZ, как 26 ноября. Счёт придёт на оплату — подтвердите его отдельно.');
  },
  onNudge(e: any) {
    const d = this.debtors.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    const stage = STAGES[d.stage];
    d.stage++;
    this.renderDebtors();
    snackbar.showSuccess(stage + ': отправлено ' + d.name.split(' ')[0]);
  },
  onFactoring() {
    snackbar.showSuccess('Заявка не создана: это витрина условий (демо)');
  },
  onPlace() {
    this.ask('place', 'Разместить ' + this.data.freeText + '?', 'На 14 дней под 13,2% (тестовая котировка). Доход ' + this.data.incomeText + '. Деньги вернутся ' + this.data.returnDate + '.');
  },
  onNego() {
    this.timers.forEach((t) => clearTimeout(t));
    this.setData({ nego: [], deal: false, dealOk: false, negoTyping: true });
    NEGO.forEach((m, i) => {
      this.timers.push(
        setTimeout(() => {
          const list = this.data.nego.concat([{ id: i, me: m.me, who: m.who, text: m.text }]);
          this.setData({ nego: list, negoTyping: i < NEGO.length - 1 });
          if (i === NEGO.length - 1) this.timers.push(setTimeout(() => this.setData({ deal: true }), 500));
        }, 900 + i * 1300)
      );
    });
  },
  onDeal() {
    this.ask('deal', 'Подписать сделку?', '598 000 ₸ за 120 кг зерна, оплата через 10 дней после отгрузки, фиксация объёма на 3 месяца.');
  }
});
