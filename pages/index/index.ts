import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { paymentBridge } from '@shared/api/platform';
import { PERSONAS, SCENARIOS, money, plain } from './scenarios';
import type { Mode, Operation, Persona, Scenario } from './scenarios';
import { saveRun } from './lastRun';

// Главный экран AI-консьержа. Фазы: idle → island (AI думает) → card (карточка момента)
// → paying → done. Сейчас сценарии — демо-данные; позже их отдаст бэкенд.

type Phase = 'idle' | 'island' | 'card' | 'paying' | 'done';

interface FeedVM extends Operation {
  amountText: string;
  positive: boolean;
  fresh: boolean;
  letter: string;
}

interface ActionVM {
  id: string;
  title: string;
  priceText: string;
  hint: string;
  checked: boolean;
  price: number;
}

const MODES: { id: number; label: string; mode: Mode }[] = [
  { id: 0, label: 'Я', mode: 'b2c' },
  { id: 1, label: 'Мой бизнес', mode: 'b2b' }
];

const STEP_TITLES = ['Разбираю операцию', 'Ищу жизненный момент', 'Подключаю агентов', 'Собираю предложение'];

function feedVM(op: Operation, fresh: boolean): FeedVM {
  return { ...op, amountText: money(op.amount), positive: op.amount > 0, fresh, letter: op.title.replace(/[^A-Za-zА-Яа-яЁё]/g, '').charAt(0).toUpperCase() };
}

function personasOf(mode: Mode): Persona[] {
  return PERSONAS.filter((p) => p.mode === mode);
}

function scenarioOf(personaId: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.personaId === personaId);
}

BccPage({
  timers: [] as number[],

  data: {
    modeItems: MODES.map((m) => ({ id: m.id, label: m.label })),
    modeIndex: 0,
    personas: [] as { id: string; name: string; role: string; active: boolean }[],
    persona: null as null | { name: string; role: string; initials: string; balanceText: string },
    personaId: '',
    feed: [] as FeedVM[],

    phase: 'idle' as Phase,
    islandText: '',
    danger: false,
    steps: [] as { id: number; title: string; state: 'wait' | 'run' | 'done' }[],
    agents: [] as { name: string; result: string; shown: boolean }[],

    scenario: null as null | {
      island: string;
      pattern: string;
      confidence: number;
      message: string;
      signals: string[];
      danger: boolean;
    },
    actions: [] as ActionVM[],
    totalText: '',
    total: 0,
    showWhy: false,
    doneTitle: '',
    doneText: ''
  },

  onLoad() {
    this.applyMode('b2c', '');
  },

  onUnload() {
    this.clearTimers();
  },

  clearTimers() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  },

  later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(fn, ms) as unknown as number);
  },

  applyMode(mode: Mode, personaId: string) {
    this.clearTimers();
    const list = personasOf(mode);
    const p = list.find((x) => x.id === personaId) || list[0];
    this.setData({
      personas: list.map((x) => ({ id: x.id, name: x.name, role: x.role, active: x.id === p.id })),
      personaId: p.id,
      persona: { name: p.name, role: p.role, initials: p.initials, balanceText: plain(p.balance) },
      feed: p.feed.map((op) => feedVM(op, false)),
      phase: 'idle',
      showWhy: false,
      scenario: null
    });
  },

  onMode(id: number) {
    this.setData({ modeIndex: id });
    this.applyMode(MODES[id].mode, '');
  },

  onPersona(e: { currentTarget: { dataset: { id: string } } }) {
    this.applyMode(MODES[this.data.modeIndex].mode, e.currentTarget.dataset.id);
  },

  // Провести операцию: она въезжает в ленту, затем раскрывается AI Island по шагам.
  onSimulate() {
    if (this.data.phase === 'island' || this.data.phase === 'paying') return;
    const s = scenarioOf(this.data.personaId);
    if (!s) return;
    this.clearTimers();

    const started = Date.now();
    const stepAt = [0, 650, 1300, 2050];
    const stepMs: number[] = [];

    this.setData({
      feed: [feedVM(s.operation, true)].concat(this.data.feed.filter((f) => f.id !== s.operation.id).map((f) => ({ ...f, fresh: false }))),
      phase: 'island',
      danger: !!s.danger,
      islandText: 'AI анализирует операцию…',
      showWhy: false,
      steps: STEP_TITLES.map((title, id) => ({ id, title, state: id === 0 ? 'run' : 'wait' })),
      agents: s.agents.map((a) => ({ ...a, shown: false }))
    });

    stepAt.forEach((at, i) => {
      if (i === 0) return;
      this.later(at, () => {
        stepMs.push(Date.now() - started);
        this.setData({
          steps: this.data.steps.map((st) => ({ ...st, state: st.id < i ? 'done' : st.id === i ? 'run' : 'wait' })),
          islandText: i === 1 ? s.pattern : i === 2 ? 'Подключаю агентов' : s.island
        });
        if (i === 2) {
          s.agents.forEach((_, k) => {
            this.later(180 * (k + 1), () => {
              this.setData({ agents: this.data.agents.map((a, j) => (j === k ? { ...a, shown: true } : a)) });
            });
          });
        }
      });
    });

    this.later(2900, () => {
      const total = s.actions.reduce((sum, a) => sum + a.price, 0);
      const totalMs = Date.now() - started;
      saveRun({
        scenario: s,
        steps: [
          { title: 'Приём операции', detail: `${s.operation.title} · ${s.operation.subtitle}`, ms: stepMs[0] || 650 },
          { title: 'Паттерн', detail: `${s.pattern} · уверенность ${s.confidence}%`, ms: (stepMs[1] || 1300) - (stepMs[0] || 650) },
          { title: 'Агенты', detail: s.agents.map((a) => `${a.name}: ${a.result}`).join('\n'), ms: (stepMs[2] || 2050) - (stepMs[1] || 1300) },
          { title: 'Предложение', detail: `Вероятность отклика ${s.propensity}% · доход банка ${plain(s.bankRevenue)}`, ms: totalMs - (stepMs[2] || 2050) }
        ],
        totalMs,
        at: new Date().toTimeString().slice(0, 8)
      });
      this.setData({
        phase: 'card',
        islandText: s.island,
        steps: this.data.steps.map((st) => ({ ...st, state: 'done' })),
        scenario: {
          island: s.island,
          pattern: s.pattern,
          confidence: s.confidence,
          message: s.message,
          signals: s.signals,
          danger: !!s.danger
        },
        actions: s.actions.map((a) => ({
          id: a.id,
          title: a.title,
          price: a.price,
          priceText: a.price > 0 ? plain(a.price) : 'бесплатно',
          hint: a.hint || '',
          checked: true
        })),
        total,
        totalText: plain(total)
      });
    });
  },

  onToggleAction(e: { currentTarget: { dataset: { id: string } } }) {
    const id = e.currentTarget.dataset.id;
    const actions = this.data.actions.map((a) => (a.id === id ? { ...a, checked: !a.checked } : a));
    const total = actions.filter((a) => a.checked).reduce((sum, a) => sum + a.price, 0);
    this.setData({ actions, total, totalText: plain(total) });
  },

  onToggleWhy() {
    this.setData({ showWhy: !this.data.showWhy });
  },

  // Оформить пакет: платное — через шторку оплаты песочницы, бесплатное — сразу.
  async onAccept() {
    if (this.data.phase !== 'card') return;
    const picked = this.data.actions.filter((a) => a.checked);
    if (!picked.length) return;
    this.setData({ phase: 'paying' });
    if (this.data.total > 0) {
      const hold = await paymentBridge.holdAmount({ orderId: Date.now() % 100000, totalAmount: this.data.total, description: 'Пакет AI-консьержа' });
      if (hold.status !== 'held') {
        this.setData({ phase: 'card' });
        this.$page.snackbar.showWarning(hold.status === 'declined' ? hold.reason : 'Оплата не прошла');
        return;
      }
    }
    this.setData({
      phase: 'done',
      doneTitle: 'Готово',
      doneText: picked.length === 1 ? picked[0].title + ' — оформлено' : `Оформлено ${picked.length} услуги одним тапом`
    });
  },

  onFraudMine() {
    this.setData({ phase: 'done', doneTitle: 'Перевод отправлен', doneText: 'Спасибо, что подтвердили. Мы запомним этот сценарий.' });
  },

  onFraudBlock() {
    this.setData({ phase: 'done', doneTitle: 'Деньги в безопасности', doneText: 'Перевод отменён, карта заблокирована. Служба безопасности перезвонит в течение 5 минут.' });
  },

  onClose() {
    this.clearTimers();
    this.setData({
      phase: 'idle',
      showWhy: false,
      feed: this.data.feed.map((f) => ({ ...f, fresh: false }))
    });
  },

  onXray() {
    my.navigateTo({ url: '/pages/xray/index' });
  }
});
