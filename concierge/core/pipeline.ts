// Конвейер одного решения: событие → проверки → детектор → инструмент → карточка.
// Повторяет шаги будущего Go (G-01…G-05), пока весь ответ считается на телефоне
// (G-06, режим demo). Каждый шаг пишет фактический вызов в журнал (G-07).

import { detect, liquidityForecast, plain, signed, tripCatalog, defaultSelection, refine } from './engine';
import type { Decision, Forecast, PaymentEvent, Prefs, Refine, Service } from './engine';
import type { ToolCall } from './store';
import { ai } from '@shared/api/ai';

export interface StepLog {
  id: string;
  title: string;
  detail: string;
  ms: number;
}

export interface Outcome {
  event: PaymentEvent;
  decision: Decision;
  services: Service[];
  selected: string[];
  forecast: Forecast | null;
  tools: ToolCall[];
  steps: StepLog[];
  ms: number;
}

function stamp(): number {
  return Date.now();
}

/** Чистит персональные реквизиты перед моделью и журналом (G-05). */
export function redact(text: string): string {
  return text
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '•••• карта')
    .replace(/\+?7[\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g, '+7 ••• •• ••')
    .replace(/\b\d{12}\b/g, 'ИИН •••');
}

export function runPipeline(e: PaymentEvent, prefs: Prefs): Outcome {
  const t0 = stamp();
  const steps: StepLog[] = [];
  const tools: ToolCall[] = [];
  const step = (id: string, title: string, detail: string, from: number) => steps.push({ id, title, detail, ms: Math.max(1, stamp() - from) });

  let t = stamp();
  step('event', 'Событие', e.merchant + ' · MCC ' + e.mcc + ' · ' + plain(e.amount) + ' · ' + e.id, t);

  t = stamp();
  const sources = [e.receipt ? 'квитанция' : null, e.balanceAfter !== undefined ? 'остаток' : null, e.payroll ? 'ведомость' : null, e.expectedIncome ? 'план поступлений' : null].filter(Boolean);
  step('guard', 'Проверки', 'Согласие: ' + (prefs.consent ? 'есть' : 'нет') + ' · реквизиты скрыты · источники: ' + (sources.length ? sources.join(', ') : 'только операция'), t);

  t = stamp();
  const decision = detect(e, prefs);
  step('detect', 'Детектор', (decision.kind === 'show' ? 'Показать: ' : 'Промолчать: ') + decision.reason, t);

  let services: Service[] = [];
  let forecast: Forecast | null = null;
  if (e.mode === 'b2c' && e.receipt) {
    t = stamp();
    services = tripCatalog(e.receipt.country, e.receipt.passengers, e.receipt.arrival);
    const ms = Math.max(1, stamp() - t);
    tools.push({
      name: 'trip_catalog',
      input: '{ country: "' + e.receipt.country + '", pax: ' + e.receipt.passengers + (e.receipt.arrival ? ', arrival: "' + e.receipt.arrival + '"' : '') + ' }',
      output: services.length ? services.map((x) => x.id + ' ' + plain(x.price)).join(', ') : '[] — страны нет в каталоге',
      ms
    });
    step('tool', 'Инструмент: каталог поездки', services.length ? services.length + ' услуги, цены в KZT' : 'пусто', t);
  }
  if (e.mode === 'b2b' && e.balanceAfter !== undefined && e.payroll) {
    t = stamp();
    forecast = liquidityForecast(e.balanceAfter, e.payroll.amount, e.expectedIncome || 0);
    tools.push({
      name: 'liquidity_forecast',
      input: '{ balance: ' + e.balanceAfter + ', payroll: ' + e.payroll.amount + ', expected: ' + (e.expectedIncome || 0) + ' }',
      output: 'after: ' + signed(forecast.after) + (forecast.deficit ? ', deficit: ' + plain(forecast.deficit) : ''),
      ms: Math.max(1, stamp() - t)
    });
    step('tool', 'Инструмент: прогноз ликвидности', 'После выплаты ' + signed(forecast.after), t);
  }

  t = stamp();
  step('card', decision.kind === 'show' ? 'Карточка' : 'Без карточки', decision.kind === 'show' ? 'Собрана карточка момента' : 'Операция в ленте, карточки нет', t);

  return { event: e, decision, services, selected: defaultSelection(services), forecast, tools, steps, ms: stamp() - t0 };
}

// ── уточнение: живая модель с откатом на правила (G-04, G-06) ──

export interface RefineResult {
  r: Refine;
  source: 'live' | 'demo';
  note?: string;
}

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      }
    );
  });
}

/**
 * live=true: модель получает выбор и разрешённые ID, отдаёт JSON
 * { selected: string[] } или { question }. Код проверяет ID и считает итог сам.
 * Любой сбой (нет бэкенда, не JSON, тайм-аут) — откат на правила, пакет не теряется.
 */
export async function refineSmart(text: string, services: Service[], selected: string[], live: boolean): Promise<RefineResult> {
  const clean = redact(text);
  if (!live) return { r: refine(clean, services, selected), source: 'demo' };
  const allowed = services.map((s) => s.id);
  try {
    const prompt =
      'Ты меняешь состав пакета услуг. Разрешённые id: ' + allowed.join(', ') + '. Сейчас выбрано: ' + selected.join(', ') +
      '. Фраза клиента: «' + clean + '». Ответь только JSON: {"selected":[...]} или {"question":"..."}';
    const ans = await timeout(ai.ask([{ role: 'user', content: prompt }]), 6000);
    const json = JSON.parse(ans.content);
    if (json && typeof json.question === 'string') return { r: { kind: 'clarify', question: json.question }, source: 'live' };
    if (json && Array.isArray(json.selected)) {
      const valid = json.selected.filter((id: string) => allowed.indexOf(id) >= 0);
      return { r: { kind: 'apply', selected: valid, note: 'Модель изменила состав' }, source: 'live' };
    }
    throw new Error('bad-shape');
  } catch (err) {
    const why = String((err && (err as Error).message) || err);
    return { r: refine(clean, services, selected), source: 'demo', note: why === 'timeout' ? 'Модель не ответила за 6 с — правила' : 'Модель недоступна — правила' };
  }
}
