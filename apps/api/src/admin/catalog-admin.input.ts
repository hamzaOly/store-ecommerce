import { fields, invalid, text, type Body } from '../auth/body.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SKU = /^[A-Z0-9][A-Z0-9-]{1,63}$/;
const ATTRIBUTE_KEY = /^[a-z][a-z0-9_]{0,39}$/;

export const MODES = ['WAREHOUSE', 'DROPSHIPPING', 'HYBRID'] as const;
export type Mode = (typeof MODES)[number];
export const STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type Status = (typeof STATUSES)[number];

export type Attributes = Record<string, string | number>;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function uuid(body: Body, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw invalid();
  }
  return value;
}

function slug(body: Body): string {
  const value = text(body, 'slug', 120);
  if (!SLUG.test(value)) {
    throw invalid();
  }
  return value;
}

function name(body: Body, key: string): string {
  const value = text(body, key, 200);
  if (value.trim() === '') {
    throw invalid();
  }
  return value;
}

function description(body: Body, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length > 10000) {
    throw invalid();
  }
  return value;
}

function expected(body: Body): Date {
  const value = body.expectedUpdatedAt;
  if (typeof value !== 'string') {
    throw invalid();
  }
  const at = new Date(value);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== value) {
    throw invalid();
  }
  return at;
}

function mode(body: Body): Mode {
  const value = body.fulfillmentMode;
  if (!MODES.includes(value as Mode)) {
    throw invalid();
  }
  return value as Mode;
}

export function attributes(body: Body): Attributes {
  const value = body.attributes;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid();
  }
  const entries = Object.entries(value);
  if (entries.length > 20) {
    throw invalid();
  }
  const clean: Attributes = {};
  for (const [key, item] of entries) {
    if (!ATTRIBUTE_KEY.test(key)) {
      throw invalid();
    }
    if (typeof item === 'string' && item.length >= 1 && item.length <= 100) {
      clean[key] = item;
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      clean[key] = item;
    } else {
      throw invalid();
    }
  }
  return clean;
}

function parentId(body: Body): string | null {
  const value = body.parentId;
  if (value === null) {
    return null;
  }
  return uuid(body, 'parentId');
}

function present(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function atLeastOne(count: number): void {
  if (count === 0) {
    throw invalid();
  }
}

export type CategoryCreate = {
  slug: string;
  nameAr: string;
  nameEn: string;
  parentId: string | null;
};

export function parseCategoryCreate(input: unknown): CategoryCreate {
  const body = fields(input, ['slug', 'nameAr', 'nameEn', 'parentId']);
  return {
    slug: slug(body),
    nameAr: name(body, 'nameAr'),
    nameEn: name(body, 'nameEn'),
    parentId: present(body, 'parentId') ? parentId(body) : null,
  };
}

export type CategoryPatch = {
  expectedUpdatedAt: Date;
  nameAr?: string;
  nameEn?: string;
  parentId?: string | null;
};

export function parseCategoryPatch(input: unknown): CategoryPatch {
  const body = fields(input, [
    'expectedUpdatedAt',
    'nameAr',
    'nameEn',
    'parentId',
  ]);
  const patch: CategoryPatch = { expectedUpdatedAt: expected(body) };
  if (present(body, 'nameAr')) {
    patch.nameAr = name(body, 'nameAr');
  }
  if (present(body, 'nameEn')) {
    patch.nameEn = name(body, 'nameEn');
  }
  if (present(body, 'parentId')) {
    patch.parentId = parentId(body);
  }
  atLeastOne(Object.keys(patch).length - 1);
  return patch;
}

export type ProductCreate = {
  categoryId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
};

export function parseProductCreate(input: unknown): ProductCreate {
  const body = fields(input, [
    'categoryId',
    'slug',
    'nameAr',
    'nameEn',
    'descriptionAr',
    'descriptionEn',
  ]);
  return {
    categoryId: uuid(body, 'categoryId'),
    slug: slug(body),
    nameAr: name(body, 'nameAr'),
    nameEn: name(body, 'nameEn'),
    descriptionAr: present(body, 'descriptionAr')
      ? description(body, 'descriptionAr')
      : '',
    descriptionEn: present(body, 'descriptionEn')
      ? description(body, 'descriptionEn')
      : '',
  };
}

export type ProductPatch = {
  expectedUpdatedAt: Date;
  categoryId?: string;
  nameAr?: string;
  nameEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
};

export function parseProductPatch(input: unknown): ProductPatch {
  const body = fields(input, [
    'expectedUpdatedAt',
    'categoryId',
    'nameAr',
    'nameEn',
    'descriptionAr',
    'descriptionEn',
  ]);
  const patch: ProductPatch = { expectedUpdatedAt: expected(body) };
  if (present(body, 'categoryId')) {
    patch.categoryId = uuid(body, 'categoryId');
  }
  if (present(body, 'nameAr')) {
    patch.nameAr = name(body, 'nameAr');
  }
  if (present(body, 'nameEn')) {
    patch.nameEn = name(body, 'nameEn');
  }
  if (present(body, 'descriptionAr')) {
    patch.descriptionAr = description(body, 'descriptionAr');
  }
  if (present(body, 'descriptionEn')) {
    patch.descriptionEn = description(body, 'descriptionEn');
  }
  atLeastOne(Object.keys(patch).length - 1);
  return patch;
}

export type VariantCreate = {
  sku: string;
  fulfillmentMode: Mode;
  attributes: Attributes;
};

export function parseVariantCreate(input: unknown): VariantCreate {
  const body = fields(input, ['sku', 'fulfillmentMode', 'attributes']);
  const sku = text(body, 'sku', 64);
  if (!SKU.test(sku)) {
    throw invalid();
  }
  return {
    sku,
    fulfillmentMode: mode(body),
    attributes: present(body, 'attributes') ? attributes(body) : {},
  };
}

export type VariantPatch = {
  expectedUpdatedAt: Date;
  fulfillmentMode?: Mode;
  attributes?: Attributes;
};

export function parseVariantPatch(input: unknown): VariantPatch {
  const body = fields(input, [
    'expectedUpdatedAt',
    'fulfillmentMode',
    'attributes',
  ]);
  const patch: VariantPatch = { expectedUpdatedAt: expected(body) };
  if (present(body, 'fulfillmentMode')) {
    patch.fulfillmentMode = mode(body);
  }
  if (present(body, 'attributes')) {
    patch.attributes = attributes(body);
  }
  atLeastOne(Object.keys(patch).length - 1);
  return patch;
}

export type ProductQuery = {
  status?: Status;
  categoryId?: string;
  q?: string;
  limit: number;
  offset: number;
};

export function parseProductQuery(
  query: Record<string, unknown>,
): ProductQuery {
  const allowed = ['status', 'categoryId', 'q', 'limit', 'offset'];
  if (Object.keys(query).some((k) => !allowed.includes(k))) {
    throw invalid();
  }
  const result: ProductQuery = { limit: 50, offset: 0 };
  if (query.status !== undefined) {
    if (!STATUSES.includes(query.status as Status)) {
      throw invalid();
    }
    result.status = query.status as Status;
  }
  if (query.categoryId !== undefined) {
    if (!isUuid(query.categoryId)) {
      throw invalid();
    }
    result.categoryId = query.categoryId;
  }
  if (query.q !== undefined) {
    if (
      typeof query.q !== 'string' ||
      query.q.length < 1 ||
      query.q.length > 64
    ) {
      throw invalid();
    }
    result.q = query.q;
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
