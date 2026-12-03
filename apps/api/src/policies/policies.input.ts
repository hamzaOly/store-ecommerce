import { fields, invalid } from '../auth/body.js';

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

function activeFrom(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw invalid();
  }
  return new Date(value).toISOString();
}

export type OrderPolicyInput = {
  reservationMinutes: number;
  extensionMinutes: number;
  maxExtensions: number;
  maxOpenOrdersPerUser: number;
  activeFrom: string | null;
};

export function parseOrderPolicy(body: unknown): OrderPolicyInput {
  const input = fields(body, [
    'reservationMinutes',
    'extensionMinutes',
    'maxExtensions',
    'maxOpenOrdersPerUser',
    'activeFrom',
  ]);
  return {
    reservationMinutes: whole(input.reservationMinutes, 1, 10_080),
    extensionMinutes: whole(input.extensionMinutes, 1, 10_080),
    maxExtensions: whole(input.maxExtensions, 0, 20),
    maxOpenOrdersPerUser: whole(input.maxOpenOrdersPerUser, 1, 100),
    activeFrom: activeFrom(input.activeFrom),
  };
}

export type PaymentPolicyInput = {
  settlementWindowMinutes: number;
  activeFrom: string | null;
};

export function parsePaymentPolicy(body: unknown): PaymentPolicyInput {
  const input = fields(body, ['settlementWindowMinutes', 'activeFrom']);
  return {
    settlementWindowMinutes: whole(input.settlementWindowMinutes, 1, 43_200),
    activeFrom: activeFrom(input.activeFrom),
  };
}
