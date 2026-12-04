import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { planFromPhrase, askGiftBook, ruleFromPhrase, suggestKorimdik } from '../../core/agent';
import type { PlanStep } from '../../core/agent';
import { store } from '../../core/store';
import { plain } from '../../core/engine';
import { themeCls } from '../../core/theme';
import { addRuleRemote } from '../../core/remote';

// I-01 несколько операций одной фразой → план → одно подтверждение.
// I-03 смешанный язык (RU/KK/шала). I-06 көрімдік с уточнением получателя.
// Вопросы к книге подарков (I-09) и правила доверенности (I-11) — тоже отсюда.

const EXAMPLES = [
  'Оплати коммуналку, раздели ужин с Асетом и отложи 50 тысяч',
  'Мамаға елу мың скинь, и коммуналку оплати',
  'Ерланға көрімдік жібер',
  'Сколько мы дарили Ерлану на свадьбу?',
  'Коммуналку плати сам до 30 тысяч'
];

interface StepVM extends PlanStep {
  amountText: string;
  state: 'wait' | 'run' | 'done';
  picked: string;
}

BccPage({
  timers: [] as any[],
  seq: 0,
  data: {
    th: themeCls(),
    examples: EXAMPLES,
    messages: [{ id: 0, me: false, text: 'Сәлем! Скажите, что сделать — разложу на шаги и покажу итог до списания.' }] as { id: number; me: boolean; text: string }[],
    thinking: false,
    draft: '',
    listening: false,
    plan: [] as StepVM[],
    totalText: '0 ₸',
    langText: '',
    blocked: '',
    confirmOpen: false,
    confirmText: '',
    executing: false,
    executed: false,
    executedText: ''
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  later(fn: () => void, ms: number) {
    this.timers.push(setTimeout(fn, ms));
  },
  say(text: string, me: boolean) {
    this.seq++;
    this.setData({ messages: this.data.messages.concat([{ id: this.seq, me, text }]) });
  },
  onExample(e: any) {
    this.setData({ draft: e.currentTarget.dataset.text });
    this.onSend();
  },
  onDraft(v: string) {
    this.setData({ draft: v });
  },
  onMic() {
    // Распознавания речи на телефоне нет: в демо — фраза на шала-казахском,
    // в проде запись уходит на бэкенд (Whisper/Gemini).
    if (this.data.listening) return;
    this.setData({ listening: true });
    const phrase = 'Мамаға елу мың скинь, и коммуналку оплати';
    this.later(() => {
      let i = 0;
      const tick = () => {
        i += 3;
        this.setData({ draft: phrase.slice(0, i) });
        if (i < phrase.length) this.later(tick, 28);
        else this.setData({ listening: false });
      };
      tick();
    }, 900);
  },
  onSend() {
    const text = (this.data.draft || '').trim();
    if (!text || this.data.thinking) return;
    this.say(text, true);
    this.setData({ draft: '', thinking: true, plan: [], executed: false, blocked: '' });
    this.later(() => this.answer(text), 700);
  },
  answer(text: string) {
    this.setData({ thinking: false });
    const t = text.toLowerCase();
    // I-09: вопрос к книге подарков
    if (/сколько|қанша|что .*подар|кто .*подар/.test(t) && /дари|подар|сыйла/.test(t)) {
      this.say(askGiftBook(text).answer, false);
      return;
    }
    // I-11: правило доверенности
    if (/сам|автомат|өзің/.test(t) && /до |лимит|кажд|ай сайын/.test(t)) {
      const r = ruleFromPhrase(text);
      if (r) {
        store.addRule(r);
        addRuleRemote(r);
        this.say('Записал правило: «' + r.what + '» до ' + plain(r.limit) + ', ' + r.when + '. Выше лимита — спрошу. Правила — в «Семье».', false);
        return;
      }
    }
    const plan = planFromPhrase(text, store.rules(), suggestKorimdik());
    if (!plan.steps.length) {
      this.say('Не нашёл операций. Попробуйте: «оплати коммуналку и отложи 20 тысяч».', false);
      return;
    }
    const steps: StepVM[] = plan.steps.map((s) => ({ ...s, amountText: s.amount ? plain(s.amount) : '—', state: 'wait', picked: '' }));
    this.say('Разложил на ' + steps.length + ' ' + (steps.length === 1 ? 'шаг' : 'шага') + '. Проверьте и подтвердите один раз.', false);
    this.setData({ plan: steps, totalText: plain(plan.total), langText: plan.lang === 'mixed' ? 'шала-казахский' : plan.lang === 'kk' ? 'қазақша' : 'русский' });
    this.check();
  },
  check() {
    const need = this.data.plan.filter((s) => s.choose && !s.picked)[0];
    const unknown = this.data.plan.filter((s) => s.kind === 'unknown')[0];
    this.setData({ blocked: need ? 'Выберите получателя: ' + need.choose!.question : unknown ? 'Есть шаг без получателя — уточните фразу' : '' });
  },
  onPick(e: any) {
    const { step, opt } = e.currentTarget.dataset;
    const plan = this.data.plan.map((s) => (s.id === step ? { ...s, picked: opt, title: 'Көрімдік · ' + opt, detail: s.detail + ' · открытка на казахском' } : s));
    this.setData({ plan });
    this.check();
  },
  onAsk() {
    const lines = this.data.plan.map((s) => s.title + ' — ' + s.amountText + (s.rule ? ' (по доверенности)' : ''));
    this.setData({ confirmOpen: true, confirmText: lines.join(' · ') });
  },
  onNo() {
    this.setData({ confirmOpen: false });
  },
  onYes() {
    if (this.data.executing) return;
    this.setData({ confirmOpen: false, executing: true });
    const plan = this.data.plan;
    plan.forEach((_s, i) => {
      this.later(() => this.setData({ plan: this.data.plan.map((x, j) => (j === i ? { ...x, state: 'run' } : x)) }), i * 650);
      this.later(() => this.setData({ plan: this.data.plan.map((x, j) => (j === i ? { ...x, state: 'done' } : x)) }), i * 650 + 450);
    });
    this.later(() => {
      const total = plan.reduce((sum, s) => sum + s.amount, 0);
      store.addHistory({ mode: 'b2c', kind: 'agent', title: 'План из фразы · ' + plan.length + ' шага', lines: plan.map((s) => s.title + ' — ' + s.amountText), amount: total });
      store.count('accepted');
      this.setData({ executing: false, executed: true, executedText: 'Выполнено ' + plan.length + ' операции на ' + plain(total) + '. Демо: деньги не списаны, запросы на оплату — тестовые.' });
      snackbar.showSuccess('План выполнен');
    }, plan.length * 650 + 300);
  },
  onHistory() {
    my.navigateTo({ url: '/concierge/pages/history/index' });
  }
});
