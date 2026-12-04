import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { GIFTS, askGiftBook, ruleFromPhrase } from '../../core/agent';
import { store } from '../../core/store';
import { plain } from '../../core/engine';

// I-09 книга подарков (вопрос словами), I-11 правила доверенности, I-12 забота о родителях.

const PARENT = [
  { id: 'u', icon: '⌂', tone: '', title: 'Коммунальные · декабрь', sub: 'Алматы Энергосбыт, Алматы Су', amount: 18600, action: 'Оплатить по доверенности' },
  { id: 'm', icon: '☎', tone: '', title: 'Мобильная связь', sub: 'Beeline · автоплатёж', amount: 3990, action: '' },
  { id: 'p', icon: '₸', tone: 'cx-ico--dark', title: 'Пенсия поступила', sub: '3 декабря · ЕНПФ', amount: 142000, action: '' },
  { id: 'd', icon: '✚', tone: 'cx-ico--coral', title: 'Аптека', sub: 'Рецепт по ОСМС · дополнительно', amount: 6400, action: 'Оплатить по доверенности' }
];

BccPage({
  hit: '' as string,
  paid: {} as Record<string, boolean>,
  data: {
    tab: 0,
    tabs: [
      { id: 0, label: 'Подарки' },
      { id: 1, label: 'Доверенность' },
      { id: 2, label: 'Родители' }
    ],
    gaveText: '',
    gotText: '',
    q: '',
    qs: ['Сколько мы дарили Ерлану на свадьбу?', 'Что нам подарила Сауле?', 'Сколько дарили Динаре?'],
    answer: '',
    gifts: [] as any[],
    rules: [] as any[],
    ruleDraft: '',
    ruleExamples: ['Такси плати сам до 5 тысяч', 'Подписки до 4 тысяч каждый месяц'],
    parentItems: [] as any[],
    payOpen: false,
    payTitle: '',
    payText: ''
  },
  onLoad(q: any) {
    if (q && q.tab) this.setData({ tab: Number(q.tab) || 0 });
  },
  onShow() {
    this.render();
  },
  render() {
    const gave = GIFTS.filter((g) => g.dir === 'gave').reduce((s, g) => s + g.amount, 0);
    const got = GIFTS.filter((g) => g.dir === 'got').reduce((s, g) => s + g.amount, 0);
    this.setData({
      gaveText: plain(gave),
      gotText: plain(got),
      gifts: GIFTS.map((g) => ({ ...g, amountText: plain(g.amount), hit: this.hit.indexOf(g.id) >= 0 })),
      rules: store.rules().map((r) => ({ ...r, limitText: plain(r.limit) })),
      parentItems: PARENT.map((p) => ({ ...p, amountText: plain(p.amount), done: !!this.paid[p.id] }))
    });
  },
  onTab(id: number) {
    this.setData({ tab: id });
  },
  onQ(v: string) {
    this.setData({ q: v });
  },
  onQs(e: any) {
    this.setData({ q: e.currentTarget.dataset.q });
    this.onAsk();
  },
  onAsk() {
    if (!this.data.q.trim()) return;
    const r = askGiftBook(this.data.q);
    this.hit = r.hits.map((h) => h.id).join(',');
    this.setData({ answer: r.answer });
    this.render();
  },
  onToggleRule(e: any) {
    store.toggleRule(e.currentTarget.dataset.id);
    this.render();
  },
  onRemoveRule(e: any) {
    store.removeRule(e.currentTarget.dataset.id);
    this.render();
  },
  onRuleDraft(v: string) {
    this.setData({ ruleDraft: v });
  },
  onRuleExample(e: any) {
    this.setData({ ruleDraft: e.currentTarget.dataset.t });
    this.onAddRule();
  },
  onAddRule() {
    const r = ruleFromPhrase(this.data.ruleDraft || '');
    if (!r) {
      snackbar.showWarning('Нужна сумма лимита: «… до 10 тысяч»');
      return;
    }
    store.addRule(r);
    this.setData({ ruleDraft: '' });
    this.render();
    snackbar.showSuccess('Правило «' + r.what + '» до ' + plain(r.limit));
  },
  payId: '',
  onPayParent(e: any) {
    const id = e.currentTarget.dataset.id;
    const p = PARENT.filter((x) => x.id === id)[0];
    const rule = store.rules().filter((r) => r.on && /коммун/i.test(r.what) && p.amount <= r.limit)[0];
    if (!rule) {
      // Нет подходящего правила доверенности — спрашиваем человека (правило 8).
      this.payId = id;
      this.setData({ payOpen: true, payTitle: p.title + ' · ' + plain(p.amount), payText: 'Правила доверенности это не покрывают. Оплатить за маму с вашей карты?' });
      return;
    }
    this.pay(id, rule.text);
  },
  onPayNo() {
    this.setData({ payOpen: false });
  },
  onPayYes() {
    this.setData({ payOpen: false });
    this.pay(this.payId, '');
  },
  pay(id: string, ruleText: string) {
    const p = PARENT.filter((x) => x.id === id)[0];
    const rule = ruleText ? { text: ruleText } : null;
    this.paid[id] = true;
    store.addHistory({ mode: 'b2c', kind: 'done', title: 'Маме: ' + p.title, lines: [rule ? 'по правилу «' + rule.text + '»' : 'подтверждено вами'], amount: p.amount });
    this.render();
    snackbar.showSuccess(rule ? 'Оплачено по правилу доверенности' : 'Оплачено, мама получит уведомление');
  },
  onGuard() {
    my.navigateTo({ url: '/concierge/pages/guard/index?who=mom' });
  }
});
