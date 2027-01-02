import { fields, invalid, text } from '../auth/body.js';
import { parseCurrency, type Currency } from '../money/currency.js';
import {
  filsAmount,
  printable,
  receiptOf,
  walletCode,
} from '../payments/claims.input.js';

export const REFUND_REASONS = [
  'OVERPAYMENT',
  'LATE_PAYMENT',
  'CANCELLED_ORDER',
  'SUPPLIER_SHORTAGE',
  'FAILED_DELIVERY',
  'PAYMENT_ERROR',
  'LEGAL_REMEDY',
] as const;

export const REFUND_STATUSES = [
  'REQUESTED',
  'APPROVED_FINANCE',
  'OWNER_APPROVAL_REQUIRED',
  'APPROVED_OWNER',
  'TRANSFER_SENT',
  'VERIFIED_COMPLETE',
  'UNKNOWN',
  'FAILED',
] as const;

const OUTCOMES = [
  'TRANSFER_SENT',
  'VERIFIED_COMPLETE',
  'UNKNOWN',
  'FAILED',
] as const;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

function pick<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (
    typeof value !== 'string' ||
    !(allowed as readonly string[]).includes(value)
  ) {
    throw invalid();
  }
  return value as T;
}

export type RefundRequestInput = {
  requestKey: string;
  amountFils: number | null;
  reason: (typeof REFUND_REASONS)[number];
  currency?: Currency;
};

export function parseRefundRequest(body: unknown): RefundRequestInput {
  const input = fields(body, [
    'requestKey',
    'amountFils',
    'reason',
    'currency',
  ]);
  const currency =
    input.currency === undefined
      ? {}
      : { currency: parseCurrency(input.currency) };
  const key = text(input, 'requestKey', 100);
  if (!KEY.test(key)) {
    throw invalid();
  }
  const reason = pick(input.reason, REFUND_REASONS);
  if (reason === 'SUPPLIER_SHORTAGE') {
    if (input.amountFils !== undefined) {
      throw invalid();
    }
    return { requestKey: key, amountFils: null, reason, ...currency };
  }
  return {
    requestKey: key,
    amountFils: filsAmount(input.amountFils),
    reason,
    ...currency,
  };
}

export function parseNoBody(body: unknown): void {
  fields(body, []);
}

export type RefundQuery = {
  status?: (typeof REFUND_STATUSES)[number];
  limit: number;
  offset: number;
};

export function parseRefundQuery(query: Record<string, unknown>): RefundQuery {
  if (
    Object.keys(query).some((k) => !['status', 'limit', 'offset'].includes(k))
  ) {
    throw invalid();
  }
  const result: RefundQuery = { limit: 25, offset: 0 };
  if (query.status !== undefined) {
    result.status = pick(query.status, REFUND_STATUSES);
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

export type ExecutionInput = {
  outcome: (typeof OUTCOMES)[number];
  walletCode: string | null;
  outboundReference: string | null;
  proof: Buffer | null;
};

export function parseExecution(body: unknown): ExecutionInput {
  const input = fields(body, [
    'outcome',
    'walletCode',
    'outboundReference',
    'proof',
  ]);
  const outcome = pick(input.outcome, OUTCOMES);
  let reference: string | null = null;
  if (input.outboundReference !== undefined) {
    const value = text(input, 'outboundReference', 128);
    if (value !== value.trim()) {
      throw invalid();
    }
    reference = printable(value);
  }
  const wallet =
    input.walletCode === undefined ? null : walletCode(input.walletCode);
  const proof = input.proof === undefined ? null : receiptOf(input.proof);
  if (reference !== null && wallet === null) {
    throw invalid();
  }
  if (outcome === 'TRANSFER_SENT' && reference === null) {
    throw invalid();
  }
  if (outcome === 'FAILED' && reference !== null) {
    throw invalid();
  }
  if (outcome === 'VERIFIED_COMPLETE' && proof === null) {
    throw invalid();
  }
  return { outcome, walletCode: wallet, outboundReference: reference, proof };
}

export type RefundPolicyInput = {
  thresholdFils: number;
  activeFrom: string | null;
};

export function parseRefundPolicy(body: unknown): RefundPolicyInput {
  const input = fields(body, ['thresholdFils', 'activeFrom']);
  let from: string | null = null;
  if (input.activeFrom !== undefined) {
    const value = input.activeFrom;
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) ||
      Number.isNaN(Date.parse(value))
    ) {
      throw invalid();
    }
    from = new Date(value).toISOString();
  }
  return { thresholdFils: filsAmount(input.thresholdFils), activeFrom: from };
}
