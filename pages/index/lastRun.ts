// Последнее срабатывание консьержа — его показывает экран «Под капотом».
// Простой модуль в памяти: живёт, пока открыто приложение.

import type { Scenario } from './scenarios';

export interface RunStep {
  title: string;
  detail: string;
  ms: number;
}

export interface LastRun {
  scenario: Scenario;
  steps: RunStep[];
  totalMs: number;
  at: string;
}

let last: LastRun | null = null;

export function saveRun(run: LastRun): void {
  last = run;
}

export function getRun(): LastRun | null {
  return last;
}
