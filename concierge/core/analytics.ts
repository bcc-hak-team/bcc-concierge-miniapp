import type { FeedOp } from './data';

export interface CategoryProfile {
  category: string;
  label: string;
  total: number;
  count: number;
  share: number;
}

export interface LocalProfile {
  opsCount: number;
  spendTotal: number;
  incomeTotal: number;
  avgDaySpend: number;
  categories: CategoryProfile[];
}

function categoryFor(op: FeedOp): { id: string; label: string } {
  const text = (op.title + ' ' + op.subtitle).toLowerCase();
  if (/glovo|wolt|delivery|достав/.test(text)) return { id: 'delivery', label: 'Доставка еды' };
  if (/air astana|flyarystan|авиа|билет|рейс/.test(text) || op.mcc === '4511') return { id: 'travel', label: 'Путешествия' };
  if (/кофе|кафе|starbucks|restaurant/.test(text) || op.mcc === '5812' || op.mcc === '5814') return { id: 'cafe', label: 'Кафе и рестораны' };
  if (/такси|yandex go|uber/.test(text) || op.mcc === '4121') return { id: 'taxi', label: 'Такси' };
  if (/magnum|супермаркет|продукт/.test(text) || op.mcc === '5411') return { id: 'groceries', label: 'Продукты' };
  if (/коммунал|алсеко|аренд/.test(text)) return { id: 'utilities', label: 'Дом и коммунальные' };
  if (op.mcc === '5912' || /аптек/.test(text)) return { id: 'health', label: 'Здоровье' };
  return { id: 'other', label: 'Другие расходы' };
}

/** Сводка по синтетической ленте; стартовые операции считаются событиями последних 90 дней. */
export function profileFromOperations(operations: FeedOp[]): LocalProfile {
  const grouped: Record<string, CategoryProfile> = {};
  let spendTotal = 0;
  let incomeTotal = 0;
  let opsCount = 0;
  operations.forEach((op) => {
    if (op.amount > 0) {
      incomeTotal += op.amount;
      return;
    }
    const amount = Math.abs(op.amount);
    if (!amount) return;
    opsCount++;
    spendTotal += amount;
    const kind = categoryFor(op);
    if (!grouped[kind.id]) grouped[kind.id] = { category: kind.id, label: kind.label, total: 0, count: 0, share: 0 };
    grouped[kind.id].total += amount;
    grouped[kind.id].count++;
  });
  const categories = Object.keys(grouped).map((id) => {
    const c = grouped[id];
    c.share = spendTotal ? c.total / spendTotal : 0;
    return c;
  }).sort((a, b) => b.total - a.total);
  return { opsCount, spendTotal, incomeTotal, avgDaySpend: Math.round(spendTotal / 90), categories };
}

/** Демо-оценка, а не банковский тариф: 1,5% от расходов с кешбэком за месяц. */
export function estimatedMonthlyCashback(profile: Pick<LocalProfile, 'categories'>): number {
  const eligible = ['delivery', 'cafe', 'groceries', 'taxi', 'shopping', 'health', 'travel'];
  const spend90d = profile.categories.filter((c) => eligible.indexOf(c.category) >= 0).reduce((sum, c) => sum + c.total, 0);
  return Math.round((spend90d / 3) * 0.015 / 10) * 10;
}

export function plainCount(n: number): string {
  return new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ');
}
