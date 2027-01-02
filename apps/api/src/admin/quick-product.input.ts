import { fields, invalid, text, type Body } from '../auth/body.js';
import { isUuid } from './catalog-admin.input.js';
import { MAX_FILS } from './pricing-admin.input.js';

export const MAX_QUANTITY = 9_999_999;

export type QuickProduct = {
  requestKey: string;
  categoryId: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  amountFils: number;
  amountUsdCents: number | null;
  quantity: number;
};

function name(body: Body, key: string): string {
  const value = text(body, key, 200);
  if (value.trim() === '') {
    throw invalid();
  }
  return value.trim();
}

function description(body: Body, key: string): string {
  const value = body[key];
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string' || value.length > 10000) {
    throw invalid();
  }
  return value;
}

function whole(body: Body, key: string, min: number, max: number): number {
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

function uuid(body: Body, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw invalid();
  }
  return value.toLowerCase();
}

export function parseQuickProduct(input: unknown): QuickProduct {
  const body = fields(input, [
    'requestKey',
    'categoryId',
    'nameAr',
    'nameEn',
    'descriptionAr',
    'descriptionEn',
    'amountFils',
    'amountUsdCents',
    'quantity',
  ]);
  return {
    requestKey: uuid(body, 'requestKey'),
    categoryId: uuid(body, 'categoryId'),
    nameAr: name(body, 'nameAr'),
    nameEn: name(body, 'nameEn'),
    descriptionAr: description(body, 'descriptionAr'),
    descriptionEn: description(body, 'descriptionEn'),
    amountFils: whole(body, 'amountFils', 1, MAX_FILS),
    amountUsdCents:
      body.amountUsdCents === undefined
        ? null
        : whole(body, 'amountUsdCents', 1, MAX_FILS),
    quantity: whole(body, 'quantity', 0, MAX_QUANTITY),
  };
}

export function slugBase(nameEn: string): string {
  const base = nameEn
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  return base === '' ? 'item' : base;
}

export function skuPrefix(categorySlug: string): string {
  const letters = categorySlug.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return letters.length >= 2 ? letters.slice(0, 3) : 'ITM';
}

export function nextFree(base: string, taken: string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) {
    return base;
  }
  let n = 2;
  while (used.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

export function nextSku(prefix: string, taken: string[]): string {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let top = 0;
  for (const sku of taken) {
    const match = pattern.exec(sku);
    if (match !== null) {
      top = Math.max(top, Number(match[1]));
    }
  }
  return `${prefix}-${String(top + 1).padStart(4, '0')}`;
}
