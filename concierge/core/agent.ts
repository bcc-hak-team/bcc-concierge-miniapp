// Агент-исполнитель на устройстве (демо-правила вместо модели):
// I-01 несколько операций одной фразой, I-03 смешанный язык RU/KK,
// I-06 көрімдік с уточнением получателя, I-09 книга подарков, I-11 правила доверенности.
// Контракт тот же, что у будущего вызова модели: фраза → структурированный план.
// Деньги двигаются только после подтверждения человеком на экране.

import { plain } from './engine';
import type { Rule } from './store';

// ── числа: «50 тысяч», «50к», «50 000», «елу мың» ──

const KK_NUM: Record<string, number> = {
  бір: 1, екі: 2, үш: 3, төрт: 4, бес: 5, алты: 6, жеті: 7, сегіз: 8, тоғыз: 9,
  он: 10, жиырма: 20, отыз: 30, қырық: 40, елу: 50, алпыс: 60, жетпіс: 70, сексен: 80, тоқсан: 90, жүз: 100
};
const RU_NUM: Record<string, number> = {
  один: 1, два: 2, три: 3, пять: 5, десять: 10, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, сто: 100
};

export function parseAmount(text: string): number {
  const t = text.toLowerCase().replace(/ё/g, 'е');
  const m = t.match(/(\d[\d\s]*[\d])\s*(тысяч|тыс|мың|млн|к(?![а-яёәіңғүұқөһa-z])|k(?![а-яёәіңғүұқөһa-z]))?|(\d)\s*(тысяч|тыс|мың|млн|к(?![а-яёәіңғүұқөһa-z])|k(?![а-яёәіңғүұқөһa-z]))?/);
  if (m) {
    const n = Number((m[1] || m[3]).replace(/\s/g, ''));
    const unit = m[2] || m[4];
    if (unit === 'млн') return n * 1000000;
    if (unit) return n * 1000;
    return n;
  }
  // словами: «елу мың», «пятьдесят тысяч»
  const words = t.split(/[^a-zа-яәіңғүұқөһ]+/);
  let acc = 0;
  let found = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const v = KK_NUM[w] !== undefined ? KK_NUM[w] : RU_NUM[w];
    if (v !== undefined) {
      acc += v;
      found = true;
    } else if (found && /^(мың|тыс|тысяч)/.test(w)) {
      return acc * 1000;
    } else if (found && /^млн/.test(w)) {
      return acc * 1000000;
    }
  }
  return found ? acc : 0;
}

// ── план из одной фразы (I-01, I-03, I-06) ──

export type StepKind = 'utility' | 'split' | 'save' | 'transfer' | 'korimdik' | 'unknown';

export interface PlanStep {
  id: string;
  kind: StepKind;
  icon: string;
  title: string;
  detail: string;
  amount: number;
  /** Правило доверенности, которое разрешает шаг без вопроса (I-11). */
  rule?: string;
  /** Нужен выбор человека: несколько совпадений в контактах. */
  choose?: { question: string; options: string[] };
}

export interface Plan {
  steps: PlanStep[];
  total: number;
  lang: 'ru' | 'kk' | 'mixed';
}

const UTILITY_BILL = 24300;
const DINNER_BILL = 25000;
const CONTACTS_ERLAN = ['Ерлан Сапаров', 'Ерлан Тулегенов'];

function langOf(text: string): 'ru' | 'kk' | 'mixed' {
  const kk = /[әіңғүұқөһ]|мың|скинь/.test(text.toLowerCase());
  const ru = /[а-я]{3,}/.test(text.toLowerCase().replace(/[әіңғүұқөһ]/g, ''));
  if (kk && ru) return 'mixed';
  return kk ? 'kk' : 'ru';
}

export function planFromPhrase(text: string, rules: Rule[], suggestKorimdik: number): Plan {
  const clauses = text
    .split(/,|;|\.| и | да | және | потом | затем /i)
    .map((c) => c.trim())
    .filter((c) => c.length > 1);
  const steps: PlanStep[] = [];
  const ruleFor = (what: RegExp, amount: number) => {
    const r = rules.filter((x) => x.on && what.test(x.what.toLowerCase()) && amount <= x.limit)[0];
    return r ? r.text : undefined;
  };

  clauses.forEach((c, i) => {
    const t = c.toLowerCase();
    const amount = parseAmount(t);
    const id = 'p' + i;
    if (/коммунал|комуслуг|ерц|квитанц|свет|газ|тұрғын/.test(t)) {
      steps.push({ id, kind: 'utility', icon: 'communal', title: 'Оплатить коммунальные', detail: 'Астана ЕРЦ · декабрь', amount: UTILITY_BILL, rule: ruleFor(/коммун/, UTILITY_BILL) });
    } else if (/раздел|подели|пополам|бөл/.test(t)) {
      const name = (c.match(/с\s+([А-ЯЁӘІҢҒҮҰҚӨҺ][а-яёәіңғүұқөһ]+?)(ом|ем|ой|ей)?(?=[^а-яёәіңғүұқөһ]|$)/) || c.match(/([А-ЯЁӘІҢҒҮҰҚӨҺ][а-яёәіңғүұқөһ]+?)(пен|мен|бен)(?=[^а-яёәіңғүұқөһ]|$)/) || [])[1] || 'другом';
      steps.push({ id, kind: 'split', icon: 'contacts', title: 'Разделить ужин · ' + name, detail: 'Счёт ' + plain(DINNER_BILL) + ' → запрос на оплату', amount: DINNER_BILL / 2 });
    } else if (/отлож|копил|накоп|жина|сақта/.test(t)) {
      const a = amount || 50000;
      steps.push({ id, kind: 'save', icon: 'safebox', title: 'Отложить в копилку «Отпуск»', detail: 'Перевод между своими счетами', amount: a });
    } else if (/көрімдік|корімдік|коримдик|корымдык|новорожд|сүйінші/.test(t)) {
      const a = amount || suggestKorimdik;
      steps.push({
        id,
        kind: 'korimdik',
        icon: 'gift',
        title: 'Көрімдік Ерлану',
        detail: amount ? 'Сумма из фразы' : 'Сумма как в прошлый раз по книге подарков',
        amount: a,
        choose: { question: 'В контактах два Ерлана. Кому?', options: CONTACTS_ERLAN }
      });
    } else if (/мам|анаға|анама|апа|папе|әке/.test(t)) {
      const a = amount || 50000;
      const who = /пап|әке/.test(t) ? 'папе' : 'маме';
      steps.push({ id, kind: 'transfer', icon: 'transfer', title: 'Перевести ' + who, detail: 'Карта BCC •• 4417', amount: a, rule: ruleFor(/мам/, a) });
    } else if (amount > 0) {
      steps.push({ id, kind: 'unknown', icon: 'question', title: 'Не понял, кому ' + plain(amount), detail: '«' + c + '» — уточните получателя', amount: 0 });
    }
  });

  return { steps, total: steps.reduce((sum, x) => sum + x.amount, 0), lang: langOf(text) };
}

// ── книга подарков (I-09) ──

export interface Gift {
  id: string;
  who: string;
  occasion: string;
  date: string;
  amount: number;
  dir: 'gave' | 'got';
}

export const GIFTS: Gift[] = [
  { id: 'g1', who: 'Ерлан', occasion: 'свадьба', date: 'август 2025', amount: 100000, dir: 'gave' },
  { id: 'g2', who: 'Ерлан', occasion: 'көрімдік', date: 'март 2026', amount: 30000, dir: 'gave' },
  { id: 'g3', who: 'Динара', occasion: 'той дочери', date: 'июнь 2026', amount: 50000, dir: 'gave' },
  { id: 'g4', who: 'Асет', occasion: 'новоселье', date: 'октябрь 2026', amount: 40000, dir: 'gave' },
  { id: 'g5', who: 'Ерлан', occasion: 'наша свадьба', date: 'май 2024', amount: 80000, dir: 'got' },
  { id: 'g6', who: 'Тётя Сауле', occasion: 'бесікке салу', date: 'сентябрь 2026', amount: 25000, dir: 'got' }
];

const OCCASION_WORDS: [RegExp, string][] = [
  [/свадьб|той|үйлен/, 'свадьба'],
  [/көрімдік|корім|коримдик|рожд/, 'көрімдік'],
  [/новосел/, 'новоселье'],
  [/бесік/, 'бесікке салу']
];

/** Кому: Ерлан → Ерлану, Динара → Динаре, Сауле → Сауле. */
function dative(who: string): string {
  if (/[ая]$/.test(who)) return who.slice(0, -1) + 'е';
  if (/[еиоуыэю]$/.test(who)) return who;
  return who + 'у';
}

export function askGiftBook(q: string): { answer: string; hits: Gift[] } {
  const t = q.toLowerCase().replace(/ё/g, 'е');
  const names = ['ерлан', 'динара', 'асет', 'сауле'];
  const name = names.filter((n) => t.indexOf(n.slice(0, 4)) >= 0)[0];
  const occ = OCCASION_WORDS.filter((o) => o[0].test(t)).map((o) => o[1])[0];
  const got = /нам|подарил[иа]? нам|получ/.test(t);
  let hits = GIFTS.filter((g) => (!name || g.who.toLowerCase().indexOf(name.slice(0, 4)) >= 0) && (!occ || g.occasion.indexOf(occ) >= 0));
  // «Сколько мы дарили Ерлану?» без повода — сводка: всего от нас и что подарили нам.
  if (name && !occ && !got) {
    const gave = hits.filter((g) => g.dir === 'gave');
    const back = hits.filter((g) => g.dir === 'got');
    if (gave.length) {
      const sum = gave.reduce((a, g) => a + g.amount, 0);
      const list = gave.map((g) => g.occasion + ' — ' + plain(g.amount)).join(', ');
      const ret = back.length ? ' Вам от ' + (back[0].who === 'Ерлан' ? 'него' : back[0].who) + ': ' + plain(back.reduce((a, g) => a + g.amount, 0)) + ' (' + back[0].occasion + ').' : '';
      return { answer: 'Всего вы подарили ' + dative(gave[0].who) + ' ' + plain(sum) + ': ' + list + '.' + ret, hits };
    }
  }
  if (got) hits = hits.filter((g) => g.dir === 'got');
  else if (name && occ) hits = hits.filter((g) => g.dir === 'gave');
  if (!hits.length) return { answer: 'В книге такого нет. Записи появляются после переводов с поводом.', hits };
  const h = hits[0];
  const verb = h.dir === 'gave' ? 'Вы подарили' : 'Вам подарил(а)';
  const answer = verb + ' ' + (h.dir === 'gave' ? dative(h.who) : h.who) + ' ' + plain(h.amount) + ' · ' + h.occasion + ', ' + h.date + '.';
  return { answer: hits.length > 1 ? answer + ' Всего записей: ' + hits.length + '.' : answer, hits };
}

/** Подсказка суммы көрімдік по прошлым похожим подаркам (I-06). */
export function suggestKorimdik(): number {
  const same = GIFTS.filter((g) => g.occasion.indexOf('көрімдік') >= 0 && g.dir === 'gave');
  return same.length ? same[0].amount : 20000;
}

// ── правила доверенности словами (I-11) ──

export function ruleFromPhrase(text: string): Rule | null {
  const t = text.toLowerCase();
  const limit = parseAmount(t.replace(/\d{1,2}[- ]?(го|е|числ)[а-я]*/g, ' '));
  if (!limit) return null;
  let what = 'Платежи';
  if (/коммун|ерц|свет|газ/.test(t)) what = 'Коммунальные';
  else if (/мам|анаға/.test(t)) what = 'Перевод маме';
  else if (/такси|yandex/.test(t)) what = 'Такси';
  else if (/подписк|netflix|spotify|yandex plus/.test(t)) what = 'Подписки';
  else if (/интернет|связ|телефон|мобил/.test(t)) what = 'Связь';
  const day = t.match(/(\d{1,2})[- ]?(го|е|числ)/);
  const when = day ? day[1] + '-е число' : /кажд.*месяц|ай сайын/.test(t) ? 'каждый месяц' : 'по счёту';
  return { id: 'r' + Date.now(), text: text.trim(), what, limit, when, on: true };
}
