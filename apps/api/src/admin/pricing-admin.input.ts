import { fields, invalid } from '../auth/body.js';

export const MAX_FILS = 1_000_000_000;

export function parseAmount(
  input: unknown,
  key: 'amountFils' | 'costFils',
): number {
  const body = fields(input, [key]);
  const value = body[key];
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_FILS
  ) {
    throw invalid();
  }
  return value;
}
