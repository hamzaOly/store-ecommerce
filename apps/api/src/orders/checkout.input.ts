import { fields, invalid } from '../auth/body.js';

export const FEE_NOTICE_VERSION = 'owner-2026-12-01';

const KEY = /^[A-Za-z0-9_-]{16,64}$/;

const ADDRESS = [
  ['area', 60, true],
  ['block', 10, true],
  ['street', 60, true],
  ['avenue', 60, false],
  ['building', 20, true],
  ['floor', 10, false],
  ['apartment', 10, false],
  ['notes', 200, false],
] as const;

export type CheckoutInput =
  | { key: string; method: 'PICKUP' }
  | {
      key: string;
      method: 'DELIVERY';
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
  ]);
  const key = input.checkoutKey;
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw invalid();
  }
  if (input.consent !== true) {
    throw invalid();
  }
  if (input.deliveryMethod === 'PICKUP') {
    if (input.address !== undefined || input.feeNoticeVersion !== undefined) {
      throw invalid();
    }
    return { key, method: 'PICKUP' };
  }
  if (input.deliveryMethod !== 'DELIVERY') {
    throw invalid();
  }
  const notice = input.feeNoticeVersion;
  if (typeof notice !== 'string' || notice.length === 0 || notice.length > 64) {
    throw invalid();
  }
  return {
    key,
    method: 'DELIVERY',
    address: address(input.address),
    feeNotice: notice,
  };
}
