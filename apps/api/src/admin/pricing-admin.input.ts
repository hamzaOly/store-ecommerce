import { fields, invalid } from '../auth/body.js';
import { parseCurrency, type Currency } from '../money/currency.js';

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

export function parsePrice(input: unknown): {
  amount: number;
  currency: Currency;
} {
  const { currency, ...rest } = fields(input, ['amountFils', 'currency']);
  return {
    amount: parseAmount(rest, 'amountFils'),
    currency: parseCurrency(currency),
  };
}
