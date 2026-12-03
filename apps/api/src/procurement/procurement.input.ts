import { fields, invalid, text } from '../auth/body.js';
import { isUuid } from '../admin/catalog-admin.input.js';

const RESULTS = ['AVAILABLE', 'PARTIAL', 'UNAVAILABLE', 'UNKNOWN'] as const;
const REASONS = [
  'STOCK_REJECTED',
  'TIMEOUT',
  'PRICE_CHANGED',
  'FULFILLMENT_FAILED',
  'CANCELLED',
] as const;
const MARKS = ['UNKNOWN', 'ESCALATED'] as const;

function uuid(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw invalid();
  }
  return value;
}

function whole(value: unknown, min: number, max: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw invalid();
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (
    typeof value !== 'string' ||
    !(allowed as readonly string[]).includes(value)
  ) {
    throw invalid();
  }
  return value as T;
}

function evidence(body: Record<string, unknown>): string {
  const value = text(body, 'evidenceReference', 500);
  if (value !== value.trim()) {
    throw invalid();
  }
  return value;
}

export type ListQuery = { limit: number; offset: number };

export function parseListQuery(query: Record<string, unknown>): ListQuery {
  if (Object.keys(query).some((k) => !['limit', 'offset'].includes(k))) {
    throw invalid();
  }
  const result: ListQuery = { limit: 25, offset: 0 };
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

export type CheckInput = {
  allocationId: string;
  result: (typeof RESULTS)[number];
  availableQuantity: number | null;
};

export function parseCheck(body: unknown): CheckInput {
  const input = fields(body, ['allocationId', 'result', 'availableQuantity']);
  const result = oneOf(input.result, RESULTS);
  const available = input.availableQuantity;
  if ((result === 'PARTIAL') !== (available !== undefined)) {
    throw invalid();
  }
  return {
    allocationId: uuid(input, 'allocationId'),
    result,
    availableQuantity:
      available === undefined ? null : whole(available, 1, 1_000_000),
  };
}

export type PurchaseOrderInput = {
  merchantReference: string;
  items: { allocationId: string; quantity: number }[];
};

export function parsePurchaseOrder(body: unknown): PurchaseOrderInput {
  const input = fields(body, ['merchantReference', 'items']);
  const reference = text(input, 'merchantReference', 64);
  if (reference !== reference.trim()) {
    throw invalid();
  }
  const raw = input.items;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) {
    throw invalid();
  }
  const items = raw.map((entry: unknown) => {
    const item = fields(entry, ['allocationId', 'quantity']);
    return {
      allocationId: uuid(item, 'allocationId'),
      quantity: whole(item.quantity, 1, 1_000_000),
    };
  });
  if (new Set(items.map((i) => i.allocationId)).size !== items.length) {
    throw invalid();
  }
  return { merchantReference: reference, items };
}

export type ConfirmationInput = {
  itemId: string;
  acceptedQuantity: number;
  confirmedUnitCostFils: number;
  evidenceReference: string;
};

export function parseConfirmation(body: unknown): ConfirmationInput {
  const input = fields(body, [
    'itemId',
    'acceptedQuantity',
    'confirmedUnitCostFils',
    'evidenceReference',
  ]);
  return {
    itemId: uuid(input, 'itemId'),
    acceptedQuantity: whole(input.acceptedQuantity, 0, 1_000_000),
    confirmedUnitCostFils: whole(input.confirmedUnitCostFils, 1, 1_000_000_000),
    evidenceReference: evidence(input),
  };
}

export type FailureInput = {
  itemId: string;
  reason: (typeof REASONS)[number];
  affectedQuantity: number;
  evidenceReference: string;
};

export function parseFailure(body: unknown): FailureInput {
  const input = fields(body, [
    'itemId',
    'reason',
    'affectedQuantity',
    'evidenceReference',
  ]);
  return {
    itemId: uuid(input, 'itemId'),
    reason: oneOf(input.reason, REASONS),
    affectedQuantity: whole(input.affectedQuantity, 1, 1_000_000),
    evidenceReference: evidence(input),
  };
}

export function parseMark(body: unknown): (typeof MARKS)[number] {
  const input = fields(body, ['status']);
  return oneOf(input.status, MARKS);
}

export type ReplacementInput = {
  evidenceReference: string;
  items: { variantId: string; quantity: number }[];
};

export function parseReplacement(body: unknown): ReplacementInput {
  const input = fields(body, ['consent', 'evidenceReference', 'items']);
  if (input.consent !== true) {
    throw invalid();
  }
  const raw = input.items;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) {
    throw invalid();
  }
  const items = raw.map((entry: unknown) => {
    const item = fields(entry, ['variantId', 'quantity']);
    return {
      variantId: uuid(item, 'variantId'),
      quantity: whole(item.quantity, 1, 10),
    };
  });
  if (new Set(items.map((i) => i.variantId)).size !== items.length) {
    throw invalid();
  }
  return { evidenceReference: evidence(input), items };
}
