import { invalid } from '../auth/body.js';

export const CURRENCIES = ['JOD', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = 'JOD';

const DIGITS: Record<Currency, number> = { JOD: 3, USD: 2 };

export function isCurrency(value: unknown): value is Currency {
  return (CURRENCIES as readonly unknown[]).includes(value);
}

export function parseCurrency(value: unknown): Currency {
  if (value === undefined) {
    return DEFAULT_CURRENCY;
  }
  if (!isCurrency(value)) {
    throw invalid();
  }
  return value;
}

export function amountText(minor: number, currency: string): string {
  if (!isCurrency(currency)) {
    throw new RangeError('unknown currency');
  }
  const digits = DIGITS[currency];
  const unit = 10 ** digits;
  const size = Math.abs(minor);
  const part = String(size % unit).padStart(digits, '0');
  return `${minor < 0 ? '-' : ''}${Math.floor(size / unit)}.${part}`;
}
