import { invalid } from '../auth/body.js';
import { parseCurrency, type Currency } from '../money/currency.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WINDOW_DAYS = 366;

export type Period = {
  from: string;
  to: string;
  unit: 'day' | 'month';
};

function day(value: unknown): string {
  if (typeof value !== 'string' || !DAY.test(value)) {
    throw invalid();
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  ) {
    throw invalid();
  }
  return value;
}

export function parsePeriod(query: Record<string, unknown>): Period {
  if (Object.keys(query).some((k) => !['from', 'to', 'unit'].includes(k))) {
    throw invalid();
  }
  const from = day(query.from);
  const to = day(query.to);
  const span =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000;
  if (span < 0 || span >= WINDOW_DAYS) {
    throw invalid();
  }
  const unit = query.unit ?? 'month';
  if (unit !== 'day' && unit !== 'month') {
    throw invalid();
  }
  return { from, to, unit };
}

export function parseRevenue(
  query: Record<string, unknown>,
): Period & { currency: Currency } {
  const { currency, ...rest } = query;
  return { ...parsePeriod(rest), currency: parseCurrency(currency) };
}

export function parseRange(query: Record<string, unknown>): Period {
  if ('unit' in query) {
    throw invalid();
  }
  return parsePeriod(query);
}

export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
