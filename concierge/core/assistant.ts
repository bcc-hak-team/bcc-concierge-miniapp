// Финансовый ассистент (чат, I-01): фраза → ответ с карточкой продукта,
// планом операций или переходом на экран консьержа. Правила на устройстве;
// живую модель вызывает страница через бэкенд команды (ключей тут нет).
// Цифры продуктов — демо-условия, не оферта банка: это пишется в карточке.

import { plain } from './engine';
import { planFromPhrase, askGiftBook, ruleFromPhrase, suggestKorimdik, parseAmount } from './agent';
import { fraudCheck, SCAM_WORDS } from './fraud';
import type { FraudCase } from './fraud';
import { parseMove } from './accounts';
import type { Account, Move } from './accounts';
import type { Plan } from './agent';
import type { Rule } from './store';

export interface ProductCard {
  title: string;
  badge: string;
  text: string;
  gain: string;
  cta: string;
  /** Экран консьержа; пусто — раздел супераппа (в демо не открывается). */
  url: string;
  /** Вместо перехода — перевод между своими счетами с подтверждением. */
  move?: Move;
}

export interface Reply {
  text: string;
  card?: ProductCard;
  plan?: Plan;
  /** Тег под ответом: откуда ответ. */
  tag: string;
  /** Правило доверенности, которое надо сохранить после ответа. */
  rule?: Rule;
  /** Сработал антифрод (S-05): перевод удержан, страница откроет проверку сама. */
  fraud?: FraudCase;
  /** Перевод между своими счетами — карточка с подтверждением. */
  move?: Move;
  /** Показать список счетов. */
  accounts?: boolean;
}

export interface Ctx {
  name: string;
  balance: number;
  /** Можно тратить в день. */
  safe: number;
  rules: Rule[];
  /** Счета клиента: карты, текущий, депозиты. */
  accounts?: Account[];
}

const has = (t: string, re: RegExp) => re.test(t);

function round(n: number, step: number): number {
  return Math.round(n / step) * step;
}

export function reply(text: string, c: Ctx): Reply {
  const t = text.toLowerCase().replace(/ё/g, 'е');
  const tag = 'AI по агрегированным данным';

  // I-09 · книга подарков
  if (has(t, /сколько|қанша|кто .*подар|что .*подар/) && has(t, /дари|подар|сыйла/)) {
    return { text: askGiftBook(text).answer, tag: 'Книга подарков семьи' };
  }

  // I-11 · правило доверенности
  if (has(t, /сам|автомат|өзің|каждое|ай сайын/) && has(t, /до |лимит|кажд|ай сайын|числ/)) {
    const r = ruleFromPhrase(text);
    if (r) {
      return {
        text: 'Записал правило: «' + r.what + '» до ' + plain(r.limit) + ', ' + r.when + '. Выше лимита — спрошу вас. Все правила — в разделе «Семья».',
        tag: 'Правило доверенности',
        rule: r
      };
    }
  }

  // Свои счета: список и переводы между ними (антифрод не нужен — деньги не уходят).
  const accs = c.accounts || [];
  if (accs.length && has(t, /мои сч|покажи сч|какие сч|мои депозит|остат|сколько (у меня )?на|мой баланс|балансы|сколько.*(счет|карт|депозит|вклад|деньг)|баланс.*(карта|счет|депозит|вклад)|что на (карте|счете|депозите)/)) {
    const total = accs.reduce((sum, a) => sum + a.balance, 0);
    return { text: 'Ваши счета — всего ' + plain(total) + '. Скажите, например: «переведи 100 тысяч с карты на депозит».', accounts: true, tag: 'Счета BCC' };
  }
  if (accs.length) {
    const mv = parseMove(text, accs);
    if (mv) {
      const from = accs.filter((a) => a.id === mv.fromId)[0];
      const to = accs.filter((a) => a.id === mv.toId)[0];
      if (!mv.amount) return { text: 'Сколько перевести с «' + from.name + '» на «' + to.name + '»? На «' + from.name + '» сейчас ' + plain(from.balance) + '.', tag: 'Между своими счетами' };
      if (mv.amount > from.balance) return { text: 'На «' + from.name + '» только ' + plain(from.balance) + ' — не хватит на ' + plain(mv.amount) + '. Перевести всё, что есть?', tag: 'Между своими счетами' };
      return {
        text: 'Перевод между вашими счетами: ' + plain(mv.amount) + ' с «' + from.name + '» на «' + to.name + '». Без комиссии, сразу. Подтвердите.',
        move: mv,
        tag: 'Между своими счетами'
      };
    }
  }

  // S-05 · антифрод-триггер до любого плана: перевод новому получателю,
  // крупная сумма, фразы мошенников. Решает тот же скоринг, что и на главной.
  if (has(t, /переведи|перевед|скинь|отправь|жібер|аудар|перечисл/)) {
    const amount = parseAmount(text);
    const known = has(t, /мам|асет|ерлан|сестр|динар|папа|әке|ана/);
    const fc = fraudCheck({
      id: 'chat-' + Date.now().toString(36),
      payee: known ? 'Получатель из контактов' : 'Новый получатель',
      channel: 'по реквизитам из чата',
      amount,
      usual: 80000,
      payeeNew: !known,
      callMin: 0,
      comment: SCAM_WORDS.test(text) ? (text.match(SCAM_WORDS) as RegExpMatchArray)[0] : '',
      newDevice: false,
      owner: 'self',
      source: 'chat'
    });
    if (fc.status === 'held') {
      return {
        text: '⛔ Остановил перевод ' + plain(amount) + ': риск ' + fc.score + ' из 100 (' + fc.signals.map((x) => x.title.toLowerCase()).join(', ') + '). Деньги не ушли — открываю проверку.',
        tag: 'Антифрод · сработал автоматически',
        fraud: fc
      };
    }
  }

  // I-01 / I-03 / I-06 · операции одной фразой
  if (has(t, /оплати|переведи|скинь|отложи|раздели|жібер|аудар|төле|көрімдік/)) {
    const plan = planFromPhrase(text, c.rules, suggestKorimdik());
    if (plan.steps.length) {
      const n = plan.steps.length;
      return {
        text: 'Разложил на ' + n + ' ' + (n === 1 ? 'шаг' : n < 5 ? 'шага' : 'шагов') + (plan.lang === 'mixed' ? ' (понял шала-казахский)' : plan.lang === 'kk' ? ' (қазақша)' : '') + '. Проверьте и подтвердите один раз — до этого ничего не списывается.',
        plan,
        tag: 'План операций'
      };
    }
  }

  // ── продукты ──
  if (has(t, /депозит|вклад|накоп|сбереж/)) {
    const sum = Math.max(100000, round(c.balance * 0.3, 10000));
    const gain = round(sum * 0.14, 100);
    const dep = accs.filter((a) => a.kind === 'deposit')[0];
    if (dep && dep.rate) {
      return {
        text: c.name + ', у вас уже есть «' + dep.name + '» под ' + dep.rate + '%. Выгоднее пополнить его — свободный остаток позволяет.',
        card: {
          title: dep.name,
          badge: dep.rate + '% годовых',
          text: 'Сейчас ' + plain(dep.balance) + '. Можно тратить в день ' + plain(c.safe) + ', безопасно отложить ' + plain(sum) + '.',
          gain: '+' + plain(round((sum * dep.rate) / 100, 100)) + ' за 12 мес к текущему доходу',
          cta: 'Пополнить на ' + plain(sum),
          url: '',
          move: { fromId: 'main', toId: dep.id, amount: sum }
        },
        tag
      };
    }
    return {
      text: c.name + ', свободный остаток позволяет начать копить уже сегодня. Подобрал вклад со снятием без потери процентов.',
      card: {
        title: 'Депозит со снятием',
        badge: 'до 14% годовых',
        text: 'Можно тратить в день ' + plain(c.safe) + ', безопасно отложить ' + plain(sum) + '.',
        gain: '+' + plain(gain) + ' за 12 мес',
        cta: 'Открыть депозит',
        url: '/concierge/pages/money/index'
      },
      tag
    };
  }
  if (has(t, /ипотек|квартир|жиль/)) {
    return {
      text: 'Посчитаю ипотеку по вашим тратам: платёж не больше 40% дохода, чтобы хватало на жизнь.',
      card: { title: 'Ипотека', badge: 'расчёт по тратам', text: 'Покажу, какой платёж вы потянете без ущерба бюджету на 24 месяца.', gain: 'Расчёт за 10 секунд', cta: 'Посчитать', url: '/concierge/pages/afford/index' },
      tag
    };
  }
  if (has(t, /авто|машин|автокредит/)) {
    return {
      text: 'Проверю, потянете ли автомобиль: учту регулярные траты и подушку на 3 месяца.',
      card: { title: 'Потяну ли авто?', badge: 'I-13', text: 'Бюджет на 24 месяца по вашим операциям, а не по анкете.', gain: 'Честный ответ «да / нет / через сколько»', cta: 'Проверить', url: '/concierge/pages/afford/index' },
      tag
    };
  }
  if (has(t, /кредит|займ|деньги в долг|рассрочк/)) {
    return {
      text: 'Прежде чем брать кредит, проверим нагрузку: сколько останется после платежа.',
      card: { title: 'Кредит наличными', badge: 'проверка нагрузки', text: 'Покажу платёж и остаток до зарплаты по вашим тратам.', gain: 'Без влияния на кредитную историю', cta: 'Рассчитать', url: '/concierge/pages/afford/index' },
      tag
    };
  }
  if (has(t, /перевод|перевести|маме|мама|родител/)) {
    return {
      text: 'Переводы близким можно делать одной фразой, а регулярные — поручить мне правилом.',
      card: { title: 'Семья и родители', badge: 'правила', text: 'Например: «Маме каждое 1-е число 50 тысяч» — выше лимита я спрошу.', gain: 'Ни одного забытого перевода', cta: 'Открыть «Семью»', url: '/concierge/pages/family/index' },
      tag
    };
  }
  if (has(t, /билет|авиа|поездк|отпуск|турци|стамбул|дубай|рейс/)) {
    return {
      text: 'Когда вы оплатите билеты, я сам соберу пакет к поездке: страховку и связь в стране. На главной это покажет AI-остров.',
      card: { title: 'Пакет к поездке', badge: 'AI-момент', text: 'Страховка и eSIM под страну и число пассажиров из квитанции.', gain: 'Один тап вместо трёх приложений', cta: 'Как это работает', url: '/concierge/pages/xray/index' },
      tag
    };
  }
  if (has(t, /инвест|акци|облигац|брокер/)) {
    return {
      text: 'Инвестиции — после подушки безопасности. Сначала отложим 3 месяца расходов, потом подберу инструмент.',
      card: { title: 'Инвестиции BCC', badge: 'раздел супераппа', text: 'Брокерский счёт и облигации — в разделе «Инвестиции».', gain: 'Сначала подушка, потом риск', cta: 'Перейти', url: '' },
      tag
    };
  }
  if (has(t, /подписк|отпис|chargeback|вернуть деньги/)) {
    return {
      text: 'Найду подписки, которыми вы не пользуетесь, и помогу отменить или вернуть списание.',
      card: { title: 'AI-переговорщик', badge: 'I-14', text: 'Подписки, возврат спорных списаний, отсрочка платежа.', gain: 'Экономия на забытых подписках', cta: 'Проверить подписки', url: '/concierge/pages/money/index?tab=subs' },
      tag
    };
  }
  if (has(t, /мошен|подозр|украл|взлом|антифрод|звонил.*банк/)) {
    return {
      text: 'Антифрод включать не нужно — он срабатывает сам: перевод новому получателю, сумма намного выше обычной, перевод во время звонка или фразы вроде «безопасный счёт». Тогда деньги удерживаются, и я сразу открываю проверку. Банк никогда не просит переводить на «безопасный счёт».',
      tag: 'Антифрод · S-05'
    };
  }
  if (has(t, /чек|счет в кафе|раздел.*счет/)) {
    return {
      text: 'Сфотографируйте чек — разложу позиции и разделю счёт между друзьями.',
      card: { title: 'Чек по фото', badge: 'I-02', text: 'Позиции, кто что ел, запросы денег друзьям.', gain: 'Без калькулятора', cta: 'Разобрать чек', url: '/concierge/pages/receipt/index' },
      tag
    };
  }
  if (has(t, /той|свадьб|юбилей|сбор/)) {
    return {
      text: 'Для тоя заведу кассу: сбор с родни, бюджет и партнёры в одном месте.',
      card: { title: 'Той-касса', badge: 'I-07', text: 'Кто сколько внёс, сколько осталось до бюджета.', gain: 'Прозрачно для всей семьи', cta: 'Открыть', url: '/concierge/pages/toy/index' },
      tag
    };
  }
  if (has(t, /бизнес|выручк|касс|зарплат.*сотруд|ведомост/)) {
    return {
      text: 'Для бизнеса слежу за кассой и предупреждаю о разрыве до выплаты зарплаты.',
      card: { title: 'Агент продавца', badge: 'S-03 · S-06', text: 'Выручка, долги, свободный остаток после обязательных платежей.', gain: 'Разрыв виден за 5 дней', cta: 'Открыть', url: '/concierge/pages/business/index' },
      tag
    };
  }
  if (has(t, /трат|сколько могу|можно тратить|бюджет|safe/)) {
    return {
      text: 'Сегодня можно тратить ' + plain(c.safe) + ' в день — это остаток, делённый на дни до конца месяца. На счёте ' + plain(c.balance) + '.',
      tag
    };
  }
  if (has(t, /что (ты )?уме|помощ|привет|сәлем|салем|здравств/)) {
    return {
      text: 'Я работаю поверх всего приложения BCC. Скажите, например: «открой депозит», «мамаға елу мың скинь», «потяну ли машину», «сколько мы дарили Ерлану». Деньги двигаю только после вашего «Да».',
      tag: 'AI-помощник BCC'
    };
  }
  return {
    text: 'Пока не понял. Попробуйте: «открой депозит», «оплати коммуналку и отложи 20 тысяч», «потяну ли машину» или выберите действие сверху.',
    tag: 'Правила на устройстве'
  };
}
