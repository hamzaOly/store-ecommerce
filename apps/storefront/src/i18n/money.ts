import type { Locale } from './messages';

export const CURRENCIES = ['JOD', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

const DIGITS: Record<Currency, number> = { JOD: 3, USD: 2 };

export function isCurrency(value: unknown): value is Currency {
  return (
    typeof value === 'string' &&
    (CURRENCIES as readonly string[]).includes(value)
  );
}

function major(minor: number, currency: Currency): number {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError('amount must be a safe integer');
  }
  return minor / 10 ** DIGITS[currency];
}

function formatter(currency: Currency, locale: Locale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-JO' : 'en-JO', {
    style: 'currency',
    currency,
    minimumFractionDigits: DIGITS[currency],
    maximumFractionDigits: DIGITS[currency],
    numberingSystem: 'latn',
  });
}

export function moneyParts(
  minor: number,
  currency: Currency,
  locale: Locale,
): { text: string; currency: boolean }[] {
  return formatter(currency, locale)
    .formatToParts(major(minor, currency))
    .map((p) =>
      p.type === 'currency'
        ? { text: p.value.replace('US$', '$'), currency: true }
        : { text: p.value, currency: false },
    );
}

export function formatMoney(
  minor: number,
  currency: Currency,
  locale: Locale,
): string {
  return moneyParts(minor, currency, locale)
    .map((p) => p.text)
    .join('');
}
