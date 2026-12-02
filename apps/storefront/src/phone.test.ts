import { COUNTRIES, latinDigits, splitInternational, toE164 } from './phone';

const API_SHAPE = /^\+[1-9][0-9]{7,14}$/;

const shifted = (digits: string, base: number) =>
  Array.from(digits, (d) => String.fromCharCode(base + Number(d))).join('');

describe('country list', () => {
  it('has unique well-formed dial codes with Kuwait first', () => {
    const dials = COUNTRIES.map((c) => c.dial);
    expect(new Set(dials).size).toBe(dials.length);
    for (const dial of dials) {
      expect(dial).toMatch(/^\+[1-9][0-9]{0,2}$/);
    }
    expect(dials[0]).toBe('+965');
    for (const country of COUNTRIES) {
      expect(country.ar).not.toBe('');
      expect(country.en).not.toBe('');
    }
  });
});

describe('latinDigits', () => {
  it('converts Arabic-Indic and Persian digits and leaves the rest', () => {
    expect(latinDigits(shifted('0123456789', 0x660))).toBe('0123456789');
    expect(latinDigits(shifted('0123456789', 0x6f0))).toBe('0123456789');
    expect(latinDigits('+965 abc-12')).toBe('+965 abc-12');
  });
});

describe('toE164', () => {
  it('accepts Kuwait numbers starting with 4, 5, 6 or 9', () => {
    for (const first of ['4', '5', '6', '9']) {
      expect(toE164('+965', `${first}0000000`)).toBe(`+965${first}0000000`);
    }
    expect(toE164('+965', '5000 0000')).toBe('+96550000000');
    expect(toE164('+965', '5000-0000')).toBe('+96550000000');
  });

  it('refuses Kuwait numbers with the wrong start or length', () => {
    for (const first of ['0', '1', '2', '3', '7', '8']) {
      expect(toE164('+965', `${first}0000000`)).toBeNull();
    }
    expect(toE164('+965', '5000000')).toBeNull();
    expect(toE164('+965', '500000000')).toBeNull();
    expect(toE164('+965', '05000000')).toBeNull();
  });

  it('builds Jordan and Saudi numbers and drops one leading zero', () => {
    expect(toE164('+962', '791234567')).toBe('+962791234567');
    expect(toE164('+962', '0791234567')).toBe('+962791234567');
    expect(toE164('+966', '512345678')).toBe('+966512345678');
    expect(toE164('+966', '0512345678')).toBe('+966512345678');
    expect(toE164('+962', '00791234567')).toBe('+791234567');
  });

  it('keeps the leading zero where the country has no trunk prefix', () => {
    expect(toE164('+973', '01234567')).toBe('+97301234567');
  });

  it('reads a pasted international number whatever the chosen code', () => {
    expect(toE164('+965', '+962 79 123 4567')).toBe('+962791234567');
    expect(toE164('+962', '00965 5000 0000')).toBe('+96550000000');
    expect(toE164('+965', '00962791234567')).toBe('+962791234567');
    expect(toE164('', '+44 7911 123456')).toBe('+447911123456');
    expect(toE164('', '0044 7911 123456')).toBe('+447911123456');
  });

  it('keeps the Kuwait rule for a pasted Kuwait number', () => {
    expect(toE164('+962', '+96510000000')).toBeNull();
    expect(toE164('', '+96510000000')).toBeNull();
    expect(toE164('', '+96550000000')).toBe('+96550000000');
  });

  it('needs the full number when no country is chosen', () => {
    expect(toE164('', '962791234567')).toBeNull();
    expect(toE164('', '791234567')).toBeNull();
    expect(toE164('', '+0123456789')).toBeNull();
  });

  it('refuses numbers that are too short or too long', () => {
    expect(toE164('+962', '1234')).toBeNull();
    expect(toE164('+962', '12345')).toBe('+96212345');
    expect(toE164('+962', '123456')).toBe('+962123456');
    expect(toE164('+962', '123')).toBeNull();
    expect(toE164('+962', '1'.repeat(13))).toBeNull();
    expect(toE164('+962', '1'.repeat(12))).toBe(`+962${'1'.repeat(12)}`);
    expect(toE164('', `+${'1'.repeat(16)}`)).toBeNull();
    expect(toE164('+962', '')).toBeNull();
  });

  it('refuses letters and stray symbols', () => {
    expect(toE164('+962', '79abc4567')).toBeNull();
    expect(toE164('+962', '791234567x')).toBeNull();
    expect(toE164('+962', '79*1234567')).toBeNull();
    expect(toE164('', '+96279abc4567')).toBeNull();
  });

  it('accepts Arabic-Indic and Persian digits', () => {
    expect(toE164('+965', shifted('50000000', 0x660))).toBe('+96550000000');
    expect(toE164('+965', shifted('50000000', 0x6f0))).toBe('+96550000000');
    expect(toE164('+962', shifted('0791234567', 0x660))).toBe('+962791234567');
    expect(toE164('', `+${shifted('962791234567', 0x660)}`)).toBe(
      '+962791234567',
    );
  });

  it('only returns numbers the API accepts', () => {
    const samples: [string, string][] = [
      ['+965', '50000000'],
      ['+962', '0791234567'],
      ['+966', '0512345678'],
      ['+20', '01012345678'],
      ['+1', '2025550100'],
      ['+44', '07911123456'],
      ['', '+39 06 1234 5678'],
    ];
    for (const [dial, local] of samples) {
      expect(toE164(dial, local)).toMatch(API_SHAPE);
    }
  });
});

describe('splitInternational', () => {
  it('splits a pasted number at the longest known code', () => {
    expect(splitInternational('+962 79 123 4567')).toEqual({
      dial: '+962',
      local: '791234567',
    });
    expect(splitInternational('00965 5000 0000')).toEqual({
      dial: '+965',
      local: '50000000',
    });
    expect(splitInternational('+1 202 555 0100')).toEqual({
      dial: '+1',
      local: '2025550100',
    });
    expect(splitInternational('+20 10 1234 5678')).toEqual({
      dial: '+20',
      local: '1012345678',
    });
  });

  it('reads Arabic-Indic digits in a pasted number', () => {
    expect(splitInternational(`+${shifted('962791234567', 0x660)}`)).toEqual({
      dial: '+962',
      local: '791234567',
    });
  });

  it('moves to the open choice for an unknown code', () => {
    expect(splitInternational('+39 06 1234 5678')).toEqual({
      dial: '',
      local: '+390612345678',
    });
    expect(splitInternational('+')).toEqual({ dial: '', local: '+' });
    expect(splitInternational('00')).toEqual({ dial: '', local: '+' });
  });

  it('leaves a national number alone', () => {
    expect(splitInternational('0791234567')).toBeNull();
    expect(splitInternational('5000 0000')).toBeNull();
    expect(splitInternational('')).toBeNull();
  });
});
