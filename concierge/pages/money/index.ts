import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain } from '../../core/engine';
import { store } from '../../core/store';
import { device } from '@shared/api/device';
import { themeCls } from '../../core/theme';

// I-04 оффер под цель (копилка → депозит до даты / автокопилка, фиксация курса),
// I-05 автоплатёж по привычке, I-14 AI-переговорщик (подписки, chargeback, отсрочка).
// Любое подключение и списание — через окно подтверждения.

interface Goal { id: string; icon: string; title: string; saved: number; target: number; date: string; offer: string; offerCalc: string; cta: string; accepted: boolean }

const DISPUTE = 'Заявление на возврат: операция Magnum 38 400 ₸ от 03.12, 19:44 — дубль операции 19:42. Товар один, чек один. Прошу вернуть 38 400 ₸. Приложен чек. Срок рассмотрения — до 30 дней, статус пришлю в пуше.';
const LETTER = 'Здравствуйте, Айдос! Пишу от ИП «Coffee Point». Мы работаем с вами 2 года и ни разу не задержали оплату. В декабре совпали аренда и зарплата, поэтому просим перенести платёж 640 000 ₸ с 10 на 20 декабря. Готовы подтвердить гарантийным письмом. Спасибо за понимание!';

BccPage({
  timers: [] as any[],
  saved: 46800,
  pending: '' as string,
  goals: [
    { id: 'trip', icon: 'airplaneup', title: 'Отпуск в Турции', saved: 420000, target: 900000, date: 'июнь', offer: 'Депозит до даты поездки под 14,5% вместо копилки', offerCalc: '420 000 ₸ на 6 мес. → +30 450 ₸ процентов к поездке', cta: 'Открыть депозит', accepted: false },
    { id: 'car', icon: 'car-1', title: 'Машина', saved: 1200000, target: 2400000, date: 'декабрь 2027', offer: 'Автокопилка: 7% от каждой зарплаты', offerCalc: '62 300 ₸ в месяц → цель на 2 мес. раньше', cta: 'Включить автокопилку', accepted: false }
  ] as Goal[],
  habits: [
    { id: 'h1', icon: 'phone', title: 'Beeline', pattern: 'вручную 4 месяца подряд, ~2-го числа', amount: 3990, limit: 5000, cashback: 1, on: false, history: ['авг', 'сен', 'окт', 'ноя'] },
    { id: 'h2', icon: 'communal', title: 'Астана ЕРЦ', pattern: 'вручную 6 месяцев, ~10-го числа', amount: 24300, limit: 30000, cashback: 1, on: false, history: ['июн', 'июл', 'авг', 'сен', 'окт', 'ноя'] },
    { id: 'h3', icon: 'graduationcap', title: 'Детский сад «Балапан»', pattern: 'вручную 3 месяца, ~1-го числа', amount: 55000, limit: 60000, cashback: 0.5, on: false, history: ['сен', 'окт', 'ноя'] }
  ],
  subs: [
    { id: 's1', icon: 'N', title: 'Netflix', why: 'Не открывали 3 месяца', price: 4990, state: 'idle' },
    { id: 's2', icon: 'Y', title: 'Yandex Plus', why: 'Дубль: семейная подписка уже есть у мужа', price: 2990, state: 'idle' },
    { id: 's3', icon: 'F', title: 'FitPass', why: '1 визит за 2 месяца', price: 19900, state: 'idle' }
  ],
  data: {
    th: themeCls(),
    tab: 0,
    tabs: [
      { id: 0, label: 'Цели' },
      { id: 1, label: 'Привычки' },
      { id: 2, label: 'Переговорщик' }
    ],
    savedText: '',
    goals: [] as any[],
    habits: [] as any[],
    subs: [] as any[],
    disputed: false,
    disputeText: '',
    letterOn: false,
    letterText: '',
    letterDone: false,
    askOpen: false,
    askTitle: '',
    askText: ''
  },
  onLoad(q: any) {
    if (q && q.tab === 'subs') this.setData({ tab: 2 });
    if (q && q.tab === 'habits') this.setData({ tab: 1 });
    if (q && q.goal === 'car') this.setData({ tab: 0 });
    this.render();
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  render() {
    this.setData({
      savedText: plain(this.saved),
      goals: this.goals.map((g) => {
        const pct = Math.round((g.saved / g.target) * 100);
        return { ...g, savedText: plain(g.saved), targetText: plain(g.target), pct, deg: Math.round(pct * 3.6) };
      }),
      habits: this.habits.map((h) => ({ ...h, limitText: plain(h.limit) })),
      subs: this.subs.map((s) => ({ ...s, priceText: plain(s.price) }))
    });
  },
  onTab(id: number) {
    this.setData({ tab: id });
  },
  ask(key: string, title: string, text: string) {
    this.pending = key;
    this.setData({ askOpen: true, askTitle: title, askText: text });
  },
  onAskNo() {
    this.pending = '';
    this.setData({ askOpen: false });
  },
  onAskYes() {
    const key = this.pending;
    this.setData({ askOpen: false });
    const [kind, id] = key.split(':');
    if (kind === 'goal') {
      const g = this.goals.filter((x) => x.id === id)[0];
      g.accepted = true;
      store.addHistory({ mode: 'b2c', kind: 'agent', title: g.cta, lines: [g.offerCalc], amount: 0 });
      snackbar.showSuccess('Готово: ' + g.cta.toLowerCase());
    }
    if (kind === 'habit') {
      const h = this.habits.filter((x) => x.id === id)[0];
      h.on = true;
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Автоплатёж: ' + h.title, lines: ['лимит ' + plain(h.limit)], amount: 0 });
      snackbar.showSuccess('Автоплатёж включён');
    }
    if (kind === 'fx') {
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Курс зафиксирован', lines: ['300 $ по 512 ₸ на 30 дней'], amount: 0 });
      snackbar.showSuccess('Курс 512 ₸ зафиксирован на 30 дней');
    }
    this.render();
  },
  onOffer(e: any) {
    const g = this.goals.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    this.ask('goal:' + g.id, g.cta + '?', g.offer + '. ' + g.offerCalc + '. Закрыть можно в любой момент.');
  },
  onFx() {
    this.ask('fx:usd', 'Зафиксировать курс?', '300 $ по 512 ₸ на 30 дней. Обмен — только когда вы решите.');
  },
  onHabit(e: any) {
    const h = this.habits.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (h.on) {
      h.on = false;
      this.render();
      return;
    }
    this.ask('habit:' + h.id, 'Автоплатёж ' + h.title + '?', 'Каждый месяц до ' + plain(h.limit) + '. Сумма выше лимита — сначала спрошу. Кэшбэк ' + h.cashback + '%.');
  },
  onCancelSub(e: any) {
    const s = this.subs.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    s.state = 'working';
    this.render();
    this.timers.push(
      setTimeout(() => {
        s.state = 'cancelled';
        this.saved += s.price;
        store.addHistory({ mode: 'b2c', kind: 'agent', title: 'Отменена подписка ' + s.title, lines: [s.why], amount: 0 });
        this.render();
        snackbar.showSuccess(s.title + ': экономия ' + plain(s.price * 12) + ' в год');
      }, 1600)
    );
  },
  typeText(field: 'disputeText' | 'letterText', text: string, done?: () => void) {
    let i = 0;
    const tick = () => {
      i += 4;
      this.setData({ [field]: text.slice(0, i) } as any);
      if (i < text.length) this.timers.push(setTimeout(tick, 18));
      else if (done) done();
    };
    tick();
  },
  onDispute() {
    this.setData({ disputed: true });
    this.typeText('disputeText', DISPUTE, () => {
      this.saved += 38400;
      this.render();
      snackbar.showSuccess('Заявление подано · деньги вернутся до 30 дней');
    });
  },
  onLetter() {
    this.setData({ letterOn: true });
    this.typeText('letterText', LETTER, () => this.setData({ letterDone: true }));
  },
  onCopyLetter() {
    device.copy(LETTER).then(() => snackbar.showSuccess('Письмо скопировано')).catch(() => undefined);
  }
});
