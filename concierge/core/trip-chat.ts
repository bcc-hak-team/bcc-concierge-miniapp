// Чат по карточке поездки без бэкенда (G-06, demo): тот же черновик, что на главной.
// Логика совпадает с server/concierge-fastapi/app/moment_chat.py: «почему» и «сколько»
// отвечаются по фактам и текущему выбору, изменение состава — правилами engine.refine,
// итог считает код. Оформить из чата нельзя — только кнопкой в карточке.

import { plain, refine, total } from './engine';
import { trText } from './i18n';
import type { Lang } from './i18n';
import type { Service } from './engine';

export interface TripDraft {
  personaId: string;
  momentId: string;
  route: string;
  city: string;
  passengers: number;
  merchant: string;
  mcc: string;
  amount: number;
  services: Service[];
  selected: string[];
  version: number;
  status: 'shown' | 'confirmed' | 'cancelled';
  /** Рассмотрено и не предложено (с причинами в X-Ray). */
  skipped: number;
}

export interface TripTurn {
  text: string;
  /** Новый выбор, если фраза изменила состав. */
  selected?: string[];
  tag: string;
}

const RE_WHY = /почему|зачем|откуда|на каком основании|неге|себеб/;
const RE_TOTAL = /сколько|итог|сумм|цен|стои|почем|қанша|канша/;
const RE_CONFIRM = /оформ|подтверд|оплат|покупа|беру|рәсімде/;
const RE_CHANGE = /убер|убра|удал|не нуж|не над|уже есть|есть уже|без |откаж|отмен|керек емес|алып таста|бар ғой| бар( |$)|только|тек |остав|нуж|добав|верн|хочу|возьм|қалдыр|қос|керек/;
const SERVICE_WORDS: Record<string, RegExp> = {
  insurance: /страх|полис|сақтандыр/,
  esim: /e-?sim|есим|е-сим|интернет|связ|роуминг|сим|байланыс/,
  transfer: /трансфер|такси|встрет|машин|көлік/
};
const SHORT: Record<string, string> = { insurance: 'страховку', esim: 'eSIM', transfer: 'трансфер' };

function names(ids: string[]): string {
  return ids.map((i) => SHORT[i] || i).join(' и ');
}

export function packageLine(d: TripDraft, lang: Lang = 'ru'): string {
  const chosen = d.services.filter((s) => d.selected.indexOf(s.id) >= 0);
  if (lang === 'kk') {
    if (!chosen.length) return 'Пакет бос — карточкада қызметті белгілеңіз.';
    return 'Пакетте: ' + chosen.map((s) => trText(s.title, lang) + ' ' + plain(s.price)).join(', ') + '. Барлығы ' + plain(total(d.services, d.selected)) + '.';
  }
  if (!chosen.length) return 'Пакет пуст — отметьте услугу в карточке.';
  return 'Сейчас в пакете: ' + chosen.map((s) => s.title + ' ' + plain(s.price)).join(', ') + '. Итого ' + plain(total(d.services, d.selected)) + '.';
}

export function whyLine(d: TripDraft, lang: Lang = 'ru'): string {
  if (lang === 'kk') {
    return 'Бағыт ' + d.route + ' (' + d.city + ') және ' + d.passengers + ' жолаушы — ' + d.merchant + ' ' + plain(d.amount) + ' төлемінің тест түбіртегінен (MCC ' + d.mcc + '). '
      + 'Бағалар — тест каталогынан: ' + d.services.map((s) => trText(s.title, lang) + ' — ' + plain(s.price)).join('; ') + '.'
      + (d.skipped ? ' Тағы ' + d.skipped + ' нұсқа қаралды, бірақ ұсынылмады — себептері «Ішкі жағында».' : '')
      + ' Сіздің растауыңызсыз карточкада ештеңе рәсімделмейді.';
  }
  const prices = d.services.map((s) => s.title + ' — ' + plain(s.price) + (s.note.indexOf('×') >= 0 ? ' (' + s.note + ')' : '')).join('; ');
  let out = 'Маршрут ' + d.route + ' (' + d.city + ') и ' + d.passengers + ' пассажира — из тестовой квитанции к платежу ' + d.merchant + ' ' + plain(d.amount) + ' (MCC ' + d.mcc + '). ';
  out += 'Цены — из тестового каталога: ' + prices + '.';
  if (d.skipped) out += ' Ещё ' + d.skipped + ' вариантов рассмотрел и не предложил — причины в «Под капотом».';
  return out + ' Без вашего подтверждения в карточке ничего не оформлю.';
}

/** null — фраза не про карточку: отвечает обычный чат. */
export function tripTurn(text: string, d: TripDraft, lang: Lang = 'ru'): TripTurn | null {
  const kk = lang === 'kk';
  const t = ' ' + text.toLowerCase().replace(/ё/g, 'е').trim() + ' ';
  const mentioned = d.services.filter((s) => SERVICE_WORDS[s.id] && SERVICE_WORDS[s.id].test(t)).map((s) => s.id);
  const changes = RE_CHANGE.test(t);
  const tag = kk ? 'Сапар · телефондағы демо' : 'Поездка · демо на телефоне';
  if (RE_WHY.test(t) && !(changes && mentioned.length)) return { text: whyLine(d, lang), tag };
  if (RE_TOTAL.test(t) && !mentioned.length) return { text: packageLine(d, lang), tag };
  if (RE_CONFIRM.test(t) && !changes) {
    return { text: packageLine(d, lang) + (kk ? ' Карточкадағы «Рәсімдеу» батырмасымен рәсімдеуге болады.' : ' Оформить можно кнопкой «Оформить» в карточке: там итог и подтверждение.'), tag };
  }
  if (!mentioned.length && !changes) return null;
  if (d.status !== 'shown') {
    if (kk) return { text: (d.status === 'confirmed' ? 'Пакет рәсімделген' : 'Ұсыныс тоқтатылған') + '. Құрамды өзгертпеймін.', tag };
    return { text: (d.status === 'confirmed' ? 'Пакет уже оформлен' : 'Предложение отменено') + '. Состав не меняю.', tag };
  }
  const r = refine(text, d.services, d.selected);
  if (r.kind === 'clarify') return { text: trText(r.question, lang), tag };
  const removed = d.selected.filter((i) => r.selected.indexOf(i) < 0);
  const added = r.selected.filter((i) => d.selected.indexOf(i) < 0);
  let head = 'Состав не изменился';
  if (removed.length && r.selected.length) head = 'Оставил ' + names(r.selected);
  else if (removed.length) head = 'Убрал ' + names(removed);
  if (added.length) head = removed.length ? head + ', добавил ' + names(added) : 'Добавил ' + names(added);
  const sum = plain(total(d.services, r.selected));
  return { text: kk ? trText(head, lang) + '. Барлығы ' + sum + '.' : head + '. Итого ' + sum + '.', selected: r.selected, tag };
}
