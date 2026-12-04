import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain } from '../../core/engine';
import { store } from '../../core/store';

// S-05 · антифрод-ангел. Событие приходит от отдельного риск-сервиса (здесь — симулятор).
// Экран показывает только статус, который вернул симулятор, и признаки соцнженерии.
// «Это я / Это не я» → новый статус от того же симулятора. I-12: сигнал доверенному лицу.

type Status = 'held' | 'released' | 'blocked';

const SIGNALS = [
  { id: 's1', w: 35, title: 'Новый получатель', hint: 'Раньше переводов ему не было' },
  { id: 's2', w: 25, title: 'Сумма в 6 раз выше обычной', hint: 'Средний перевод — 80 000 ₸' },
  { id: 's3', w: 20, title: 'Перевод во время звонка', hint: 'Входящий 7 минут с незнакомого номера' },
  { id: 's4', w: 12, title: 'В комментарии «безопасный счёт»', hint: 'Типичная фраза мошенников' }
];

// Симулятор риск-сервиса: отдаёт статус, экран его не придумывает.
const riskService = {
  decide(answer: 'me' | 'not_me'): { code: string; status: Status } {
    return answer === 'me' ? { code: 'RELEASED_BY_CLIENT', status: 'released' } : { code: 'CANCELLED_CARD_LOCKED', status: 'blocked' };
  }
};

BccPage({
  timers: [] as any[],
  who: '',
  data: {
    status: 'held' as Status,
    statusCode: 'ON_HOLD',
    statusTitle: '',
    statusText: '',
    op: { title: '', sub: '', amountText: '' },
    risk: 0,
    riskDeg: 0,
    signals: [] as any[],
    trusted: '',
    notified: false
  },
  onLoad(q: any) {
    this.who = (q && q.who) || '';
    this.start();
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  start() {
    const mom = this.who === 'mom';
    const amount = mom ? 300000 : 480000;
    this.setData({
      status: 'held',
      statusCode: 'ON_HOLD',
      statusTitle: 'Операция на удержании',
      statusText: 'Деньги не ушли. Подтвердите, что это вы.',
      op: { title: 'Перевод: Ахметов Р.', sub: 'Карта другого банка •• 9921 · ' + (mom ? 'из профиля мамы' : 'сейчас'), amountText: plain(amount) },
      trusted: mom ? 'Вы — для мамы, Гульнары' : 'Сестра · Динара (по вашему выбору)',
      notified: false,
      risk: 0,
      riskDeg: 0,
      signals: SIGNALS.map((s) => ({ ...s, shown: false }))
    });
    let acc = 0;
    SIGNALS.forEach((s, i) => {
      this.timers.push(
        setTimeout(() => {
          acc += s.w;
          this.setData({ signals: this.data.signals.map((x, j) => (j <= i ? { ...x, shown: true } : x)), risk: acc, riskDeg: Math.round((acc / 100) * 360) });
        }, 300 + i * 350)
      );
    });
    store.count('warnings');
  },
  apply(answer: 'me' | 'not_me') {
    const r = riskService.decide(answer);
    const blocked = r.status === 'blocked';
    this.setData({
      status: r.status,
      statusCode: r.code,
      statusTitle: blocked ? 'Перевод отменён' : 'Перевод проведён',
      statusText: blocked ? 'Карта временно заблокирована. Перевыпуск — бесплатно, в приложении.' : 'Спасибо! Похожие переводы этому получателю больше не остановим.'
    });
    store.addHistory({ mode: 'b2c', kind: blocked ? 'hidden' : 'done', title: blocked ? 'Антифрод: перевод отменён' : 'Антифрод: подтверждено клиентом', lines: [r.code], amount: 0 });
  },
  onNotMe() {
    this.apply('not_me');
  },
  onMe() {
    this.apply('me');
  },
  onNotify() {
    this.setData({ notified: true });
    snackbar.showSuccess('Доверенное лицо получит пуш (демо)');
  },
  onRestart() {
    this.timers.forEach((t) => clearTimeout(t));
    this.start();
  }
});
