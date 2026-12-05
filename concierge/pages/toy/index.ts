import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain, dayMonth, addDays } from '../../core/engine';
import { store } from '../../core/store';
import { shareLink } from '../../core/share';
import { themeCls } from '../../core/theme';

// I-08 Той-касса: бюджет, отчёт, оплата партнёров с кошелька.
// I-07 семейный сбор по ссылке. I-10 напоминания о семейных датах.
// Деньги тестовые; оплата партнёра — только после подтверждения в окне.

const BUDGET = 6000000;
const GOAL = 1500000;

const CATS = [
  { id: 'hall', icon: 'realestate', title: 'Той-хана', plan: 2800000, spent: 1400000 },
  { id: 'food', icon: 'cooking', title: 'Дастархан', plan: 1600000, spent: 0 },
  { id: 'host', icon: 'microphone', title: 'Тамада и музыка', plan: 600000, spent: 650000 },
  { id: 'decor', icon: 'flower', title: 'Декор', plan: 450000, spent: 120000 },
  { id: 'photo', icon: 'cameraphoto', title: 'Фото и видео', plan: 350000, spent: 0 },
  { id: 'dress', icon: 'clothes', title: 'Наряды', plan: 200000, spent: 180000 }
];

const PARTNERS = [
  { id: 'p1', icon: 'realestate', title: 'Той-хана «Алтын Сарай»', sub: 'Остаток по договору', price: 1400000, plan: 'рассрочка 0% на 3 мес. — по желанию', cat: 'hall' },
  { id: 'p2', icon: 'cameraphoto', title: 'Studio Qazaq Frame', sub: 'Фото + клип, 8 часов', price: 320000, plan: 'кэшбэк 5% партнёра', cat: 'photo' },
  { id: 'p3', icon: 'flower', title: 'Гүлдер декор', sub: 'Арка, столы, президиум', price: 280000, plan: 'кэшбэк 3%', cat: 'decor' }
];

const RELATIVES = ['Сауле апай', 'Бекзат ага', 'Динара', 'Ерлан', 'Әжем', 'Тимур', 'Айжан'];

BccPage({
  seq: 0,
  wallet: 2350000,
  cats: CATS.map((c) => ({ ...c })),
  partners: PARTNERS.map((p) => ({ ...p, paid: false })),
  payId: '',
  givers: [
    { id: 'g1', name: 'Сауле апай', note: 'Мен де қуаныштымын! 🌸', amount: 100000 },
    { id: 'g2', name: 'Бекзат ага', note: 'Құтты болсын', amount: 150000 },
    { id: 'g3', name: 'Динара', note: 'с работы собрали', amount: 80000 },
    { id: 'g4', name: 'Әжем', note: 'батамды берем', amount: 200000 }
  ] as { id: string; name: string; note: string; amount: number; fresh?: boolean }[],
  data: {
    th: themeCls(),
    tab: 0,
    tabs: [
      { id: 0, label: 'Бюджет' },
      { id: 1, label: 'Сбор' },
      { id: 2, label: 'Партнёры' },
      { id: 3, label: 'Даты' }
    ],
    walletText: '',
    budgetText: plain(BUDGET),
    spentText: '',
    spentPct: 0,
    budget: [] as any[],
    collectedText: '',
    goalText: plain(GOAL),
    collectedPct: 0,
    givers: [] as any[],
    partners: [] as any[],
    events: [] as any[],
    payOpen: false,
    payTitle: '',
    payText: ''
  },
  onLoad(q: any) {
    if (q && q.tab) this.setData({ tab: Number(q.tab) || 0 });
    const today = new Date();
    const mk = (id: string, days: number, title: string, sub: string) => {
      const d = addDays(today, days);
      const [dd, mm] = dayMonth(d).split(' ');
      return { id, d: dd, m: mm.slice(0, 3), title, sub };
    };
    this.setData({
      events: [
        mk('e1', 9, 'Бесікке салу у Ерлана', 'Сыну Ерлана 40 дней · по көрімдік от 12 ноября'),
        mk('e2', 34, 'Тұсаукесер у Динары', 'Дочке 1 год · обычно дарят 20–30 тыс. ₸'),
        mk('e3', 61, 'Юбилей Әжем — 70 лет', 'Семейный сбор на путёвку в санаторий')
      ]
    });
    this.render();
  },
  render() {
    const spent = this.cats.reduce((s, c) => s + c.spent, 0);
    const collected = this.givers.reduce((s, g) => s + g.amount, 0);
    this.setData({
      walletText: plain(this.wallet),
      spentText: plain(spent),
      spentPct: Math.round((spent / BUDGET) * 100),
      budget: this.cats.map((c) => ({ id: c.id, icon: c.icon, title: c.title, planText: plain(c.plan), spentText: plain(c.spent), pct: Math.min(100, Math.round((c.spent / c.plan) * 100)), over: c.spent > c.plan })),
      collectedText: plain(collected),
      collectedPct: Math.min(100, Math.round((collected / GOAL) * 100)),
      givers: this.givers.map((g) => ({ id: g.id, name: g.name, note: g.note, amountText: plain(g.amount), initial: g.name.charAt(0), fresh: !!g.fresh })),
      partners: this.partners.map((p) => ({ id: p.id, icon: p.icon, title: p.title, sub: p.sub, priceText: plain(p.price), plan: p.plan, paid: p.paid }))
    });
  },
  onTab(id: number) {
    this.setData({ tab: id });
  },
  async onShare() {
    const r = await shareLink('Той Айгерим & Нурлан', 'Скинемся на общий подарок молодым 💍 Перевод по ссылке, приложение не нужно:', 'https://bcc-hak-team.github.io/bcc-ai-concierge/');
    if (r === 'copied') snackbar.showSuccess('Ссылка на сбор скопирована');
    if (r === 'shared') snackbar.showSuccess('Приглашение отправлено');
  },
  onSimGift() {
    this.seq++;
    const name = RELATIVES[this.seq % RELATIVES.length];
    const amount = [30000, 50000, 70000, 100000][this.seq % 4];
    this.givers = [{ id: 'n' + this.seq, name, note: 'по ссылке · без приложения', amount, fresh: true }].concat(this.givers.map((g) => ({ ...g, fresh: false })));
    this.wallet += amount;
    this.render();
    snackbar.showSuccess(name + ' +' + plain(amount));
  },
  onPayPartner(e: any) {
    const p = this.partners.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (!p) return;
    this.payId = p.id;
    this.setData({ payOpen: true, payTitle: p.title + ' · ' + plain(p.price), payText: 'Спишем с кошелька тоя. Останется ' + plain(this.wallet - p.price) + '.' });
  },
  onPayNo() {
    this.setData({ payOpen: false });
  },
  onPayYes() {
    const p = this.partners.filter((x) => x.id === this.payId)[0];
    this.setData({ payOpen: false });
    if (!p || p.paid) return;
    if (p.price > this.wallet) {
      snackbar.showWarning('На кошельке не хватает — запустите сбор');
      return;
    }
    p.paid = true;
    this.wallet -= p.price;
    this.cats.forEach((c) => {
      if (c.id === p.cat) c.spent += p.price;
    });
    store.addHistory({ mode: 'b2c', kind: 'done', title: 'Той-касса: ' + p.title, lines: [p.sub, 'с кошелька тоя'], amount: p.price });
    this.render();
    snackbar.showSuccess('Оплачено, чек в отчёте');
  },
  onGiftIdea() {
    snackbar.showSuccess('Идеи: золотой браслет-бесік, 25 000 ₸ · Подарок от партнёра');
  },
  onStartPool() {
    this.setData({ tab: 1 });
  }
});
