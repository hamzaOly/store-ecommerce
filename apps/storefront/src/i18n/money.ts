import type { Locale } from './messages';

const FILS_PER_DINAR = 1000;

export function formatKwd(fils: number, locale: Locale): string {
  if (!Number.isSafeInteger(fils)) {
    throw new RangeError('fils must be a safe integer');
  }
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-KW' : 'en-KW', {
    style: 'currency',
    currency: 'KWD',
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
    numberingSystem: 'latn',
  }).format(fils / FILS_PER_DINAR);
}
