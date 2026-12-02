export type Country = {
  dial: string;
  ar: string;
  en: string;
  trunk: boolean;
};

export const COUNTRIES: readonly Country[] = [
  { dial: '+965', ar: 'الكويت', en: 'Kuwait', trunk: false },
  { dial: '+966', ar: 'السعودية', en: 'Saudi Arabia', trunk: true },
  { dial: '+971', ar: 'الإمارات', en: 'United Arab Emirates', trunk: true },
  { dial: '+973', ar: 'البحرين', en: 'Bahrain', trunk: false },
  { dial: '+974', ar: 'قطر', en: 'Qatar', trunk: false },
  { dial: '+968', ar: 'عُمان', en: 'Oman', trunk: false },
  { dial: '+962', ar: 'الأردن', en: 'Jordan', trunk: true },
  { dial: '+20', ar: 'مصر', en: 'Egypt', trunk: true },
  { dial: '+963', ar: 'سوريا', en: 'Syria', trunk: true },
  { dial: '+961', ar: 'لبنان', en: 'Lebanon', trunk: true },
  { dial: '+964', ar: 'العراق', en: 'Iraq', trunk: true },
  { dial: '+970', ar: 'فلسطين', en: 'Palestine', trunk: true },
  { dial: '+90', ar: 'تركيا', en: 'Turkey', trunk: true },
  { dial: '+44', ar: 'بريطانيا', en: 'United Kingdom', trunk: true },
  {
    dial: '+1',
    ar: 'أمريكا وكندا',
    en: 'United States and Canada',
    trunk: false,
  },
];

export const KUWAIT = '+965';

const SEPARATORS = /[\s\-.()]/g;
const E164 = /^\+[1-9][0-9]{7,14}$/;
const KUWAIT_LOCAL = /^[4569][0-9]{7}$/;

export function latinDigits(text: string): string {
  return Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 0x660 && code <= 0x669) {
      return String(code - 0x660);
    }
    if (code >= 0x6f0 && code <= 0x6f9) {
      return String(code - 0x6f0);
    }
    return char;
  }).join('');
}

function compact(text: string): string {
  return latinDigits(text).replace(SEPARATORS, '');
}

function international(text: string): string | null {
  if (text.startsWith('+')) {
    return text;
  }
  return text.startsWith('00') ? `+${text.slice(2)}` : null;
}

export function toE164(dial: string, local: string): string | null {
  const text = compact(local);
  let full = international(text);
  if (full === null) {
    const country = COUNTRIES.find((c) => c.dial === dial);
    const national =
      country?.trunk === true && text.startsWith('0') ? text.slice(1) : text;
    full = `${dial}${national}`;
  }
  if (!E164.test(full)) {
    return null;
  }
  if (
    full.startsWith(KUWAIT) &&
    !KUWAIT_LOCAL.test(full.slice(KUWAIT.length))
  ) {
    return null;
  }
  return full;
}

export function splitInternational(
  text: string,
): { dial: string; local: string } | null {
  const full = international(compact(text));
  if (full === null) {
    return null;
  }
  const match = COUNTRIES.filter((c) => full.startsWith(c.dial)).sort(
    (a, b) => b.dial.length - a.dial.length,
  )[0];
  return match === undefined
    ? { dial: '', local: full }
    : { dial: match.dial, local: full.slice(match.dial.length) };
}
