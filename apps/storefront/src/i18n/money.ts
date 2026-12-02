import type { Locale } from './messages';

const FILS_PER_DINAR = 1000;

function dinars(fils: number): number {
  if (!Number.isSafeInteger(fils)) {
    throw new RangeError('fils must be a safe integer');
  }
  return fils / FILS_PER_DINAR;
}

function formatter(locale: Locale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-KW' : 'en-KW', {
    style: 'currency',
    currency: 'KWD',
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
    numberingSystem: 'latn',
  });
}

export function formatKwd(fils: number, locale: Locale): string {
  return formatter(locale).format(dinars(fils));
}

export function kwdParts(
  fils: number,
  locale: Locale,
): { text: string; currency: boolean }[] {
  return formatter(locale)
    .formatToParts(dinars(fils))
    .map((p) => ({ text: p.value, currency: p.type === 'currency' }));
}
