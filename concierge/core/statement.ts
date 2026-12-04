import type { FeedOp } from './data';

function splitCsvLine(line: string, separator: string): string[] {
  const cells: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '"') {
      if (quoted && line.charAt(i + 1) === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === separator && !quoted) {
      cells.push(value.trim());
      value = '';
    } else value += ch;
  }
  cells.push(value.trim());
  return cells;
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[\s_\-]+/g, '').replace(/[ё]/g, 'е');
}

function amountValue(value: string): number {
  let raw = value.replace(/[₸тг\s\u00a0]/gi, '').replace(/−/g, '-');
  if (raw.indexOf(',') >= 0 && raw.indexOf('.') < 0) raw = raw.replace(',', '.');
  raw = raw.replace(/,(?=\d{3}(?:\D|$))/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '');
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.round(parsed) : NaN;
}

/** Разбирает распространённые CSV/TSV выгрузки; содержимое остаётся в приложении. */
export function parseStatementCsv(text: string, prefix = 'statement'): FeedOp[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  const first = lines[0];
  const separators = [',', ';', '\t'];
  let separator = ',';
  let bestCount = 0;
  separators.forEach((candidate) => {
    const count = splitCsvLine(first, candidate).length;
    if (count > bestCount) {
      bestCount = count;
      separator = candidate;
    }
  });
  const headers = splitCsvLine(first, separator).map(normalizeHeader);
  const merchantIndex = headers.findIndex((h) => ['merchant', 'описание', 'операция', 'торговаяточка', 'наименование'].indexOf(h) >= 0);
  const amountIndex = headers.findIndex((h) => ['amount', 'сумма', 'суммаоперации'].indexOf(h) >= 0);
  const dateIndex = headers.findIndex((h) => ['date', 'дата', 'датаоперации'].indexOf(h) >= 0);
  const mccIndex = headers.findIndex((h) => h === 'mcc');
  if (merchantIndex < 0 || amountIndex < 0) return [];
  const operations: FeedOp[] = [];
  for (let i = 1; i < lines.length; i++) {
    const row = splitCsvLine(lines[i], separator);
    const merchant = row[merchantIndex] || '';
    const amount = amountValue(row[amountIndex] || '');
    if (!merchant || !Number.isFinite(amount) || amount === 0) continue;
    const date = dateIndex >= 0 ? row[dateIndex] || '' : '';
    const mcc = mccIndex >= 0 ? row[mccIndex] || '' : '';
    operations.push({
      id: prefix + '-' + i,
      title: merchant,
      subtitle: [date, mcc ? 'MCC ' + mcc : ''].filter(Boolean).join(' · ') || 'Импорт из CSV',
      amount,
      icon: amount > 0 ? 'cashadd' : 'card',
      mcc,
      at: date,
      accountId: 'imported'
    });
  }
  return operations;
}
