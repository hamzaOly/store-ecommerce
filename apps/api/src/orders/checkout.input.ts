import { fields, invalid } from '../auth/body.js';
import { parseCurrency, type Currency } from '../money/currency.js';
import { isCountry } from './countries.js';

export const FEE_NOTICE_VERSION = 'world-2026-12-29';

const KEY = /^[A-Za-z0-9_-]{16,64}$/;

const ADDRESS = [
  ['country', 2, true],
  ['city', 80, true],
  ['region', 80, false],
  ['street', 120, true],
  ['building', 80, false],
  ['postalCode', 20, false],
  ['notes', 200, false],
] as const;

export type CheckoutInput =
  | { key: string; currency: Currency; method: 'PICKUP' }
  | {
      key: string;
      currency: Currency;
      method: 'DELIVERY';
      country: string;
      address: Record<string, string>;
      feeNotice: string;
    };

function clean(value: unknown, max: number, required: boolean): string {
  if (value === undefined || value === null) {
    if (required) {
      throw invalid();
    }
    return '';
  }
  if (typeof value !== 'string') {
    throw invalid();
  }
  const text = value.trim();
  if (required && text === '') {
    throw invalid();
  }
  if (text.length > max) {
    throw invalid();
  }
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 || code === 127) {
      throw invalid();
    }
  }
  return text;
}

function address(value: unknown): Record<string, string> {
  const names = ADDRESS.map(([name]) => name as string);
  const input = fields(value, names);
  const result: Record<string, string> = {};
  for (const [name, max, required] of ADDRESS) {
    const text = clean(input[name], max, required);
    if (text !== '') {
      result[name] = text;
    }
  }
  return result;
}

export function parseCheckout(body: unknown): CheckoutInput {
  const input = fields(body, [
    'checkoutKey',
    'deliveryMethod',
    'address',
    'feeNoticeVersion',
    'consent',
    'currency',
  ]);
  const key = input.checkoutKey;
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw invalid();
  }
  if (input.consent !== true) {
    throw invalid();
  }
  const currency = parseCurrency(input.currency);
  if (input.deliveryMethod === 'PICKUP') {
    if (input.address !== undefined || input.feeNoticeVersion !== undefined) {
      throw invalid();
    }
    return { key, currency, method: 'PICKUP' };
  }
  if (input.deliveryMethod !== 'DELIVERY') {
    throw invalid();
  }
  const notice = input.feeNoticeVersion;
  if (typeof notice !== 'string' || notice.length === 0 || notice.length > 64) {
    throw invalid();
  }
  const place = address(input.address);
  if (!isCountry(place.country)) {
    throw invalid();
  }
  return {
    key,
    currency,
    method: 'DELIVERY',
    country: place.country,
    address: place,
    feeNotice: notice,
  };
}
