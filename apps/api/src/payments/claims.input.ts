import { decodeImage } from '../admin/image-admin.input.js';
import { fields, invalid, text } from '../auth/body.js';

const CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function walletCode(value: unknown): string {
  if (typeof value !== 'string' || !CODE.test(value)) {
    throw invalid();
  }
  return value;
}

export function printable(value: string): string {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      throw invalid();
    }
  }
  return value;
}

export function parseInstructions(body: unknown): { walletCode: string } {
  const input = fields(body, ['walletCode']);
  return { walletCode: walletCode(input.walletCode) };
}

export function filsAmount(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_000_000_000
  ) {
    throw invalid();
  }
  return value;
}

export function receiptOf(value: unknown): Buffer {
  return decodeImage(fields(value, ['data']).data);
}

export type ClaimInput = {
  walletCode: string;
  claimedAmountFils: number | null;
  customerReference: string | null;
  receipt: Buffer | null;
};

export function parseClaim(body: unknown): ClaimInput {
  const input = fields(body, [
    'walletCode',
    'claimedAmountFils',
    'customerReference',
    'receipt',
  ]);
  let reference: string | null = null;
  if (input.customerReference !== undefined) {
    const value = text(input, 'customerReference', 128);
    if (value !== value.trim()) {
      throw invalid();
    }
    reference = printable(value);
  }
  const receipt = input.receipt === undefined ? null : receiptOf(input.receipt);
  if (reference === null && receipt === null) {
    throw invalid();
  }
  return {
    walletCode: walletCode(input.walletCode),
    claimedAmountFils:
      input.claimedAmountFils === undefined
        ? null
        : filsAmount(input.claimedAmountFils),
    customerReference: reference,
    receipt,
  };
}
