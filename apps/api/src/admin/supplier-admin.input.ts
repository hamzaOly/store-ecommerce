import { fields, invalid, text, type Body } from '../auth/body.js';
import { isUuid } from './catalog-admin.input.js';

const SUPPLIER_CODE = /^[A-Z0-9][A-Z0-9-]{1,63}$/;
const EXTERNAL_SKU = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const PHONE = /^\+[1-9][0-9]{6,14}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const KEY = /^[A-Za-z0-9._:-]{8,128}$/;

export const AVAILABILITY = [
  'AVAILABLE',
  'PARTIAL',
  'UNAVAILABLE',
  'UNKNOWN',
] as const;
export type Availability = (typeof AVAILABILITY)[number];

function present(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function name(body: Body, key: string): string {
  const value = text(body, key, 200);
  if (value.trim() === '') {
    throw invalid();
  }
  return value;
}

function nullable(
  body: Body,
  key: string,
  pattern: RegExp,
  max: number,
): string | null {
  const value = body[key];
  if (value === null) {
    return null;
  }
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > max ||
    !pattern.test(value)
  ) {
    throw invalid();
  }
  return value;
}

function integer(body: Body, key: string, min: number, max: number): number {
  const value = body[key];
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw invalid();
  }
  return value;
}

function instant(body: Body, key: string): Date {
  const value = body[key];
  if (typeof value !== 'string') {
    throw invalid();
  }
  const at = new Date(value);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== value) {
    throw invalid();
  }
  return at;
}

function uuid(body: Body, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw invalid();
  }
  return value;
}

export type SupplierFields = {
  nameAr?: string;
  nameEn?: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
};

function contacts(body: Body, into: SupplierFields): void {
  if (present(body, 'contactPhone')) {
    into.contactPhone = nullable(body, 'contactPhone', PHONE, 16);
  }
  if (present(body, 'contactEmail')) {
    into.contactEmail = nullable(body, 'contactEmail', EMAIL, 254);
  }
}

export type SupplierCreate = SupplierFields & {
  code: string;
  nameAr: string;
  nameEn: string;
};

export function parseSupplierCreate(input: unknown): SupplierCreate {
  const body = fields(input, [
    'code',
    'nameAr',
    'nameEn',
    'contactPhone',
    'contactEmail',
  ]);
  const code = text(body, 'code', 64);
  if (!SUPPLIER_CODE.test(code)) {
    throw invalid();
  }
  const made: SupplierCreate = {
    code,
    nameAr: name(body, 'nameAr'),
    nameEn: name(body, 'nameEn'),
  };
  contacts(body, made);
  return made;
}

export type SupplierPatch = SupplierFields & {
  expectedUpdatedAt: Date;
  status?: 'ACTIVE' | 'INACTIVE';
};

export function parseSupplierPatch(input: unknown): SupplierPatch {
  const body = fields(input, [
    'expectedUpdatedAt',
    'nameAr',
    'nameEn',
    'contactPhone',
    'contactEmail',
    'status',
  ]);
  const patch: SupplierPatch = {
    expectedUpdatedAt: instant(body, 'expectedUpdatedAt'),
  };
  if (present(body, 'nameAr')) {
    patch.nameAr = name(body, 'nameAr');
  }
  if (present(body, 'nameEn')) {
    patch.nameEn = name(body, 'nameEn');
  }
  if (present(body, 'status')) {
    if (body.status !== 'ACTIVE' && body.status !== 'INACTIVE') {
      throw invalid();
    }
    patch.status = body.status;
  }
  contacts(body, patch);
  if (Object.keys(patch).length === 1) {
    throw invalid();
  }
  return patch;
}

export type OfferCreate = {
  variantId: string;
  externalSku: string;
  leadTimeDays: number;
  minQuantity: number;
  maxQuantity: number | null;
};

function quantities(body: Body): { min?: number; max?: number | null } {
  const out: { min?: number; max?: number | null } = {};
  if (present(body, 'minQuantity')) {
    out.min = integer(body, 'minQuantity', 1, 1_000_000);
  }
  if (present(body, 'maxQuantity')) {
    out.max =
      body.maxQuantity === null
        ? null
        : integer(body, 'maxQuantity', 1, 1_000_000);
  }
  return out;
}

export function parseOfferCreate(input: unknown): OfferCreate {
  const body = fields(input, [
    'variantId',
    'externalSku',
    'leadTimeDays',
    'minQuantity',
    'maxQuantity',
  ]);
  const sku = text(body, 'externalSku', 64);
  if (!EXTERNAL_SKU.test(sku)) {
    throw invalid();
  }
  const q = quantities(body);
  const min = q.min ?? 1;
  const max = q.max ?? null;
  if (max !== null && max < min) {
    throw invalid();
  }
  return {
    variantId: uuid(body, 'variantId'),
    externalSku: sku,
    leadTimeDays: integer(body, 'leadTimeDays', 0, 365),
    minQuantity: min,
    maxQuantity: max,
  };
}

export type OfferPatch = {
  expectedUpdatedAt: Date;
  leadTimeDays?: number;
  minQuantity?: number;
  maxQuantity?: number | null;
  active?: boolean;
};

export function parseOfferPatch(input: unknown): OfferPatch {
  const body = fields(input, [
    'expectedUpdatedAt',
    'leadTimeDays',
    'minQuantity',
    'maxQuantity',
    'active',
  ]);
  const patch: OfferPatch = {
    expectedUpdatedAt: instant(body, 'expectedUpdatedAt'),
  };
  if (present(body, 'leadTimeDays')) {
    patch.leadTimeDays = integer(body, 'leadTimeDays', 0, 365);
  }
  const q = quantities(body);
  if (q.min !== undefined) {
    patch.minQuantity = q.min;
  }
  if (q.max !== undefined) {
    patch.maxQuantity = q.max;
  }
  if (present(body, 'active')) {
    if (typeof body.active !== 'boolean') {
      throw invalid();
    }
    patch.active = body.active;
  }
  if (Object.keys(patch).length === 1) {
    throw invalid();
  }
  if (
    patch.minQuantity !== undefined &&
    typeof patch.maxQuantity === 'number' &&
    patch.maxQuantity < patch.minQuantity
  ) {
    throw invalid();
  }
  return patch;
}

export type ObservationInput = {
  status: Availability;
  quantity: number | null;
  observedAt: Date;
  validUntil: Date;
  operationKey: string;
  sourceNote: string | null;
};

export function parseObservation(input: unknown): ObservationInput {
  const body = fields(input, [
    'status',
    'quantity',
    'observedAt',
    'validUntil',
    'operationKey',
    'sourceNote',
  ]);
  if (!AVAILABILITY.includes(body.status as Availability)) {
    throw invalid();
  }
  const status = body.status as Availability;
  const hasQuantity = present(body, 'quantity') && body.quantity !== null;
  if ((status === 'PARTIAL') !== hasQuantity) {
    throw invalid();
  }
  const key = text(body, 'operationKey', 128);
  if (!KEY.test(key)) {
    throw invalid();
  }
  const observedAt = instant(body, 'observedAt');
  const validUntil = instant(body, 'validUntil');
  if (validUntil.getTime() <= observedAt.getTime()) {
    throw invalid();
  }
  let sourceNote: string | null = null;
  if (present(body, 'sourceNote') && body.sourceNote !== null) {
    sourceNote = text(body, 'sourceNote', 500);
  }
  return {
    status,
    quantity: hasQuantity ? integer(body, 'quantity', 1, 1_000_000) : null,
    observedAt,
    validUntil,
    operationKey: key,
    sourceNote,
  };
}

export function parseOfferCost(input: unknown): {
  costFils: number;
  validUntil: Date;
} {
  const body = fields(input, ['costFils', 'validUntil']);
  return {
    costFils: integer(body, 'costFils', 1, 1_000_000_000),
    validUntil: instant(body, 'validUntil'),
  };
}

export type OfferQuery = {
  variantId?: string;
  supplierId?: string;
  limit: number;
  offset: number;
};

export function parseOfferQuery(query: Record<string, unknown>): OfferQuery {
  if (
    Object.keys(query).some(
      (k) => !['variantId', 'supplierId', 'limit', 'offset'].includes(k),
    )
  ) {
    throw invalid();
  }
  const result: OfferQuery = { limit: 50, offset: 0 };
  for (const key of ['variantId', 'supplierId'] as const) {
    if (query[key] !== undefined) {
      if (!isUuid(query[key])) {
        throw invalid();
      }
      result[key] = query[key];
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

export function parseAt(query: Record<string, unknown>): Date | undefined {
  if (Object.keys(query).some((k) => k !== 'at')) {
    throw invalid();
  }
  if (query.at === undefined) {
    return undefined;
  }
  if (typeof query.at !== 'string') {
    throw invalid();
  }
  const at = new Date(query.at);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== query.at) {
    throw invalid();
  }
  return at;
}
