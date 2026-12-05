import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimatedMonthlyCashback } from '../concierge/core/analytics';

test('оценка кешбэка берётся из подходящих категорий профиля за 90 дней', () => {
  const estimate = estimatedMonthlyCashback({
    categories: [
      { category: 'delivery', label: 'Доставка еды', total: 120000, count: 8, share: 0.3 },
      { category: 'cafe', label: 'Кафе', total: 60000, count: 6, share: 0.15 },
      { category: 'transfers', label: 'Переводы людям', total: 300000, count: 10, share: 0.55 }
    ]
  });

  assert.equal(estimate, 900);
});
