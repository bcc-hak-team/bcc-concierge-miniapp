import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { detect, plain } from '../../core/engine';
import type { PaymentEvent, Prefs } from '../../core/engine';
import { EVALS } from '../../core/data';
import { themeCls } from '../../core/theme';

// X-04 · матрица сценариев: поиск по режиму и типу операции, статусы
// «Можно запустить» и «Идея»; запуск отдаёт событие в тот же детектор.
// G-08 · evals: 24 размеченные операции одной кнопкой, точность детектора.

// Для проверки детектора — чистые настройки: согласие есть, лимитов нет.
const CLEAN: Prefs = { hintsOn: true, categoriesOff: [], hidden: [], consent: true, weeklyLimit: 0, shownThisWeek: 0 };

type Kind = 'card' | 'transfer' | 'balance' | 'risk';
interface Row {
  id: string;
  mode: 'b2c' | 'b2b';
  kind: Kind;
  title: string;
  input: string;
  event?: PaymentEvent;
  url?: string;
}

const ev = (id: string): PaymentEvent => EVALS.filter((e) => e.id === id)[0].event;

const ROWS: Row[] = [
  { id: 'S-01', mode: 'b2c', kind: 'card', title: 'Поездка: пакет к билетам', input: 'Air Astana 185 000 ₸ + квитанция ALA → IST на двоих', event: ev('e01') },
  { id: 'S-02', mode: 'b2c', kind: 'card', title: 'Тот же платёж без квитанции', input: 'Air Astana 185 000 ₸, маршрут неизвестен', event: ev('e02') },
  { id: 'S-03', mode: 'b2b', kind: 'balance', title: 'Кассовый разрыв', input: 'Остаток 1 190 000 ₸, зарплата 1 600 000 ₸ через 5 дней', event: ev('e11') },
  { id: 'S-03b', mode: 'b2b', kind: 'balance', title: 'Разрыв закрыт поступлением', input: 'То же + ожидается 600 000 ₸', event: ev('e12') },
  { id: 'S-04', mode: 'b2c', kind: 'card', title: 'Трансфер к поездке', input: 'Квитанция с временем прилёта 14:20', event: { id: 's04', mode: 'b2c', merchant: 'Air Astana', mcc: '4511', amount: 185000, currency: 'KZT', receipt: { from: 'ALA', to: 'IST', city: 'Стамбул', country: 'TR', passengers: 2, arrival: '14:20' } } },
  { id: 'S-05', mode: 'b2c', kind: 'risk', title: 'Антифрод-ангел', input: 'Перевод 480 000 ₸ новому получателю во время звонка', url: '/concierge/pages/guard/index' },
  { id: 'S-06', mode: 'b2b', kind: 'balance', title: 'Свободный остаток', input: '15 млн ₸ на конец дня, календарь обязательств', url: '/concierge/pages/business/index?tab=surplus' },
  { id: 'I-01', mode: 'b2c', kind: 'transfer', title: 'Несколько операций фразой', input: '«Оплати коммуналку, раздели ужин с Асетом и отложи 50 тысяч»', url: '/concierge/pages/agent/index' },
  { id: 'I-08', mode: 'b2c', kind: 'transfer', title: 'Той-касса', input: 'Бюджет тоя 6 млн ₸, сбор с родни', url: '/concierge/pages/toy/index' },
  { id: 'I-13', mode: 'b2c', kind: 'balance', title: 'Потяну ли машину?', input: '12 млн ₸, взнос и срок ползунками', url: '/concierge/pages/afford/index' },
  { id: 'I-15', mode: 'b2b', kind: 'balance', title: 'Агент продавца', input: 'Выручка за день, должники, факторинг', url: '/concierge/pages/business/index' }
];

const KIND_LABEL: Record<Kind, string> = { card: 'Карточный платёж', transfer: 'Перевод', balance: 'Остаток', risk: 'Риск' };

BccPage({
  timers: [] as any[],
  verdicts: {} as Record<string, { text: string; show: boolean; reason: string }>,
  data: {
    th: themeCls(),
    modeTab: 0,
    modeTabs: [
      { id: 0, label: 'Все' },
      { id: 1, label: 'Я' },
      { id: 2, label: 'Бизнес' }
    ],
    kindOn: '' as string,
    kinds: [] as any[],
    rows: [] as any[],
    evalTotal: EVALS.length,
    evalRows: [] as any[],
    passed: 0,
    doneCount: 0,
    accuracy: 0,
    ringDeg: 0,
    progress: 0,
    running: false
  },
  onLoad() {
    this.render();
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  render() {
    const mode = this.data.modeTab === 1 ? 'b2c' : this.data.modeTab === 2 ? 'b2b' : '';
    const kind = this.data.kindOn;
    const rows = ROWS.filter((r) => (!mode || r.mode === mode) && (!kind || r.kind === kind)).map((r) => {
      const v = this.verdicts[r.id];
      return {
        id: r.id,
        title: r.title,
        input: r.input,
        runnable: !!r.event,
        url: r.url || '',
        modeText: r.mode === 'b2c' ? 'Я' : 'Бизнес',
        kindText: KIND_LABEL[r.kind],
        verdict: v ? v.text : '',
        verdictShow: v ? v.show : false,
        verdictReason: v ? v.reason : ''
      };
    });
    const kinds = (Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ id: k, label: KIND_LABEL[k], on: k === kind }));
    this.setData({ rows, kinds });
  },
  onMode(id: number) {
    this.setData({ modeTab: id });
    this.render();
  },
  onKind(e: any) {
    const id = e.currentTarget.dataset.id;
    this.setData({ kindOn: this.data.kindOn === id ? '' : id });
    this.render();
  },
  onRun(e: any) {
    const r = ROWS.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (!r || !r.event) return;
    const d = detect(r.event, CLEAN);
    this.verdicts[r.id] = { text: d.kind === 'show' ? 'показать' : 'промолчать', show: d.kind === 'show', reason: d.reason + ' · ' + plain(r.event.amount) };
    this.render();
  },
  onOpen(e: any) {
    my.navigateTo({ url: e.currentTarget.dataset.url });
  },
  onEvals() {
    if (this.data.running) return;
    this.timers.forEach((t) => clearTimeout(t));
    this.setData({ running: true, evalRows: [], passed: 0, doneCount: 0, accuracy: 0, ringDeg: 0, progress: 0 });
    let passed = 0;
    const rows: any[] = [];
    EVALS.forEach((c, i) => {
      this.timers.push(
        setTimeout(() => {
          const d = detect(c.event, CLEAN);
          const ok = d.kind === c.expect;
          if (ok) passed++;
          rows.unshift({ id: c.id, title: c.title, reason: d.reason, got: d.kind, ok });
          const done = i + 1;
          const acc = Math.round((passed / done) * 100);
          this.setData({ evalRows: rows.slice(), passed, doneCount: done, accuracy: acc, ringDeg: Math.round((acc / 100) * 360), progress: Math.round((done / EVALS.length) * 100), running: done < EVALS.length });
        }, 120 * (i + 1))
      );
    });
  }
});
