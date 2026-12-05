// G-08: телефон и бэкенд прогоняют одни и те же размеченные операции.
import './runtime';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EVALS } from '../concierge/core/data';
import { detect } from '../concierge/core/engine';

const CASES = JSON.parse(readFileSync(join(__dirname, '..', 'server', 'concierge-fastapi', 'evals', 'cases.json'), 'utf8'));

test('контрольные операции телефона совпадают с evals/cases.json бэкенда', () => {
  assert.equal(CASES.length, EVALS.length);
  EVALS.forEach((c, i) => {
    const b = CASES[i];
    assert.equal(b.id, c.id);
    assert.equal(b.expect, c.expect);
    assert.equal(b.event.mcc, c.event.mcc);
    assert.equal(b.event.amount, c.event.amount);
    assert.equal(!!b.event.receipt, !!c.event.receipt, c.id);
  });
});

test('локальный детектор проходит все 24 операции', () => {
  const prefs = { hintsOn: true, categoriesOff: [], hidden: [], consent: true, weeklyLimit: 0, shownThisWeek: 0 };
  const bad = EVALS.filter((c) => detect(c.event, prefs as any).kind !== c.expect).map((c) => c.id);
  assert.deepEqual(bad, []);
});
