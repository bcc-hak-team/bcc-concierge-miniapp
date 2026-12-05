import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { plain } from '../../core/engine';
import { store } from '../../core/store';
import { personaById } from '../../core/data';
import { fraudCheck, scamTransfer } from '../../core/fraud';
import { riskAnswer, sync } from '../../core/backend';
import type { FraudCase } from '../../core/fraud';
import { themeCls } from '../../core/theme';

// S-05 · антифрод-ангел. Экран открывается сам, когда сработал триггер:
// подозрительный перевод на главной, в плане из чата или сигнал от мамы (I-12).
// Решение («удержать») — от риск-сервиса (здесь его симулятор, core/fraud.ts);
// экран показывает признаки и передаёт ответ клиента обратно.

type Status = 'held' | 'released' | 'blocked';

// Ответ риск-сервиса на «Это я / Это не я».
const riskService = {
  decide(answer: 'me' | 'not_me'): { code: string; status: Status } {
    return answer === 'me' ? { code: 'RELEASED_BY_CLIENT', status: 'released' } : { code: 'CANCELLED_CARD_LOCKED', status: 'blocked' };
  }
};

BccPage({
  busy: false,
  timers: [] as any[],
  fc: null as FraudCase | null,
  data: {
    th: themeCls(),
    status: 'held' as Status,
    statusCode: 'ON_HOLD',
    statusTitle: '',
    statusText: '',
    trigger: '',
    op: { title: '', sub: '', amountText: '' },
    risk: 0,
    riskDeg: 0,
    signals: [] as any[],
    trusted: '',
    notified: false
  },
  onLoad(q: any) {
    const who = (q && q.who) || '';
    // Сигнал от мамы — свой случай; иначе берём тот, что положил триггер.
    const fc = who === 'mom' ? fraudCheck(scamTransfer('mom')) : store.fraud() || fraudCheck(scamTransfer('self'));
    this.fc = fc;
    this.start();
  },
  onUnload() {
    this.timers.forEach((t) => clearTimeout(t));
  },
  start() {
    const fc = this.fc as FraudCase;
    const e = fc.event;
    const mom = e.owner === 'mom';
    const where = e.source === 'chat' ? 'план из чата' : mom ? 'профиль мамы' : 'перевод с главной';
    this.setData({
      status: 'held',
      statusCode: fc.code,
      statusTitle: 'Операция на удержании',
      statusText: 'Деньги не ушли. Сработал антифрод: риск ' + fc.score + ' из 100.',
      trigger: 'Триггер: ' + where + ' · порог удержания 60 · ' + (fc.source === 'live' ? 'риск-сервис бэкенда' : 'правила на телефоне'),
      op: { title: 'Перевод: ' + e.payee, sub: e.channel + (mom ? ' · из профиля мамы' : ''), amountText: plain(e.amount) },
      trusted: mom ? 'Вы — для мамы, Гульнары' : 'Сестра · Динара (по вашему выбору)',
      notified: false,
      risk: 0,
      riskDeg: 0,
      signals: fc.signals.map((s) => ({ ...s, shown: false }))
    });
    let acc = 0;
    fc.signals.forEach((s, i) => {
      this.timers.push(
        setTimeout(() => {
          acc = Math.min(100, acc + s.w);
          this.setData({ signals: this.data.signals.map((x, j) => (j <= i ? { ...x, shown: true } : x)), risk: acc, riskDeg: Math.round((acc / 100) * 360) });
        }, 300 + i * 350)
      );
    });
    store.count('warnings');
  },
  async apply(answer: 'me' | 'not_me') {
    const fc = this.fc as FraudCase;
    if (this.busy) return;
    let r = riskService.decide(answer);
    if (fc.caseId) {
      // Кейс риск-сервиса бэкенда: статус показываем только тот, что он вернул. Не ответил — остаётся удержание.
      this.busy = true;
      const res = await riskAnswer(store.personaId('b2c'), fc.caseId, answer).catch(() => null);
      this.busy = false;
      if (!res || (res.status !== 'RELEASED_BY_CLIENT' && res.status !== 'CANCELLED_CARD_LOCKED')) {
        snackbar.showSuccess('Риск-сервис не ответил. Перевод остаётся на удержании, деньги не ушли.');
        return;
      }
      r = { code: res.status, status: res.status === 'RELEASED_BY_CLIENT' ? 'released' : 'blocked' };
    }
    const blocked = r.status === 'blocked';
    this.setData({
      status: r.status,
      statusCode: r.code,
      statusTitle: blocked ? 'Перевод отменён' : 'Перевод проведён',
      statusText: blocked ? 'Деньги остались у вас. Карта временно заблокирована, перевыпуск — бесплатно.' : 'Спасибо! Похожие переводы этому получателю больше не остановим.'
    });
    // Проведённый перевод с главной списывается только сейчас — после ответа клиента.
    if (!blocked && fc.caseId) {
      // Перевод провёл бэкенд — лента и баланс с него.
      sync(store.personaId('b2c')).catch(() => false);
    } else if (!blocked && fc.event.source === 'home' && fc.event.owner === 'self') {
      const p = personaById(store.personaId('b2c'));
      store.charge(p.id, { id: fc.event.id, title: 'Перевод: ' + fc.event.payee, subtitle: 'Подтверждено вами после проверки', amount: -fc.event.amount, icon: '→' });
    }
    store.setFraud(null);
    store.addHistory({ mode: 'b2c', kind: blocked ? 'hidden' : 'done', title: blocked ? 'Антифрод: перевод отменён' : 'Антифрод: подтверждено клиентом', lines: [r.code, 'риск ' + fc.score], amount: blocked ? 0 : fc.event.amount });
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
  onDone() {
    my.navigateBack();
  }
});
