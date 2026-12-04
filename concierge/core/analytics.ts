import type { ClientProfile } from './remote';

// Демо-оценка кешбэка: 1,5% от расходов по категориям, где обычно есть кешбэк.
// Исходные суммы приходят из агрегата бэкенда за последние 90 дней.
const CASHBACK_CATEGORIES: Record<string, boolean> = {
  delivery: true,
  cafe: true,
  groceries: true,
  taxi: true,
  shopping: true,
  health: true,
  travel: true
};

export function estimatedMonthlyCashback(profile: Pick<ClientProfile, 'categories'>): number {
  const eligibleSpend90d = profile.categories
    .filter((category) => CASHBACK_CATEGORIES[category.category])
    .reduce((sum, category) => sum + category.total, 0);
  return Math.round((eligibleSpend90d / 3) * 0.015 / 10) * 10;
}
