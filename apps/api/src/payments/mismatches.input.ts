import { fields, invalid } from '../auth/body.js';

const KINDS = ['UNDERPAID', 'OVERPAID', 'REFUND_DUE'] as const;
const OUTCOMES = ['OPEN', 'SETTLED', 'EXCESS_PENDING', 'REFUND_DUE'] as const;
const REASONS = ['NOT_PAID', 'UNDERPAID_WINDOW'] as const;

export type CancelReason = (typeof REASONS)[number];

export function parseCancel(body: unknown): CancelReason {
  const input = fields(body, ['reason']);
  if (
    typeof input.reason !== 'string' ||
    !(REASONS as readonly string[]).includes(input.reason)
  ) {
    throw invalid();
  }
  return input.reason as CancelReason;
}

export type ExceptionQuery = {
  kind?: string;
  outcome?: string;
  limit: number;
  offset: number;
};

export function parseExceptionQuery(
  query: Record<string, unknown>,
): ExceptionQuery {
  if (
    Object.keys(query).some(
      (k) => !['kind', 'outcome', 'limit', 'offset'].includes(k),
    )
  ) {
    throw invalid();
  }
  const result: ExceptionQuery = { limit: 25, offset: 0 };
  for (const [key, allowed] of [
    ['kind', KINDS],
    ['outcome', OUTCOMES],
  ] as const) {
    const raw = query[key];
    if (raw !== undefined) {
      if (
        typeof raw !== 'string' ||
        !(allowed as readonly string[]).includes(raw)
      ) {
        throw invalid();
      }
      result[key] = raw;
    }
  }
  for (const key of ['limit', 'offset'] as const) {
    const raw = query[key];
    if (raw !== undefined) {
      if (typeof raw !== 'string' || !/^[0-9]{1,6}$/.test(raw)) {
        throw invalid();
      }
      result[key] = Number(raw);
    }
  }
  if (result.limit < 1 || result.limit > 100) {
    throw invalid();
  }
  return result;
}
