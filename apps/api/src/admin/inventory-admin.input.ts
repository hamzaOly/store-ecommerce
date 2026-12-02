import { fields, invalid, text, type Body } from '../auth/body.js';
import { isUuid } from './catalog-admin.input.js';

const KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const MAX_DELTA = 1_000_000;

export const REASONS = ['INITIAL', 'RECEIPT', 'ADJUSTMENT'] as const;
export type Reason = (typeof REASONS)[number];

export type MovementInput = {
  variantId: string;
  locationId: string;
  reason: Reason;
  delta: number;
  operationKey: string;
  note: string | null;
};

function uuid(body: Body, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw invalid();
  }
  return value;
}

export function parseMovement(input: unknown): MovementInput {
  const body = fields(input, [
    'variantId',
    'locationId',
    'reason',
    'delta',
    'operationKey',
    'note',
  ]);
  const reason = body.reason;
  if (!REASONS.includes(reason as Reason)) {
    throw invalid();
  }
  const delta = body.delta;
  if (
    typeof delta !== 'number' ||
    !Number.isInteger(delta) ||
    delta === 0 ||
    Math.abs(delta) > MAX_DELTA
  ) {
    throw invalid();
  }
  if (reason !== 'ADJUSTMENT' && delta < 0) {
    throw invalid();
  }
  const key = text(body, 'operationKey', 128);
  if (!KEY.test(key)) {
    throw invalid();
  }
  let note: string | null = null;
  if (Object.prototype.hasOwnProperty.call(body, 'note')) {
    if (body.note !== null) {
      note = text(body, 'note', 500);
    }
  }
  return {
    variantId: uuid(body, 'variantId'),
    locationId: uuid(body, 'locationId'),
    reason: reason as Reason,
    delta,
    operationKey: key,
    note,
  };
}

export type StockQuery = {
  variantId?: string;
  locationId?: string;
  inventoryId?: string;
  limit: number;
  offset: number;
};

export function parseStockQuery(
  query: Record<string, unknown>,
  allowed: string[],
): StockQuery {
  if (Object.keys(query).some((k) => !allowed.includes(k))) {
    throw invalid();
  }
  const result: StockQuery = { limit: 50, offset: 0 };
  for (const key of ['variantId', 'locationId', 'inventoryId'] as const) {
    const raw = query[key];
    if (raw !== undefined) {
      if (!isUuid(raw)) {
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
