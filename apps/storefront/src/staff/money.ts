import type { Currency } from '../i18n/money';

const SHAPE: Record<Currency, RegExp> = {
  JOD: /^(\d{1,6})(?:\.(\d{1,3}))?$/,
  USD: /^(\d{1,6})(?:\.(\d{1,2}))?$/,
};
const DIGITS: Record<Currency, number> = { JOD: 3, USD: 2 };
const FILS_PER_DOLLAR = 709;

export function parseMoney(text: string, currency: Currency): number | null {
  const match = SHAPE[currency].exec(text.trim());
  if (match === null) {
    return null;
  }
  const digits = DIGITS[currency];
  const minor =
    Number(match[1]) * 10 ** digits +
    Number((match[2] ?? '').padEnd(digits, '0'));
  return minor > 0 ? minor : null;
}

export function suggestDollars(dinars: string): string {
  const fils = parseMoney(dinars, 'JOD');
  if (fils === null) {
    return '';
  }
  return (
    Math.max(1, Math.round((fils * 100) / FILS_PER_DOLLAR)) / 100
  ).toFixed(2);
}
