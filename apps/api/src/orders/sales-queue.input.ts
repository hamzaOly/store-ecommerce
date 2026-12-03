import { invalid } from '../auth/body.js';

const FULFILLMENT = [
  'WAITING_FINANCE',
  'SALES_REVIEW',
  'AWAITING_SUPPLIER',
  'PREPARING',
  'READY_FOR_PICKUP',
  'READY_FOR_DELIVERY',
  'HANDED_OFF',
  'DELIVERED',
  'PARTIAL_EXCEPTION',
] as const;

export type SalesQuery = {
  fulfillment?: string;
  limit: number;
  offset: number;
};

export function parseSalesQuery(query: Record<string, unknown>): SalesQuery {
  if (
    Object.keys(query).some(
      (k) => !['fulfillment', 'limit', 'offset'].includes(k),
    )
  ) {
    throw invalid();
  }
  const result: SalesQuery = { limit: 25, offset: 0 };
  const status = query.fulfillment;
  if (status !== undefined) {
    if (
      typeof status !== 'string' ||
      !(FULFILLMENT as readonly string[]).includes(status)
    ) {
      throw invalid();
    }
    result.fulfillment = status;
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
