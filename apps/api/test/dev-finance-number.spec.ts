import {
  SYNTHETIC_FINANCE,
  SYNTHETIC_SALES,
  devNumbers,
} from '../scripts/dev-finance-number.ts';

describe('local Finance number', () => {
  it('keeps the synthetic numbers when the value is empty or missing', () => {
    for (const raw of [undefined, '', '   ']) {
      expect(devNumbers(raw)).toEqual({
        finance: SYNTHETIC_FINANCE,
        sales: SYNTHETIC_SALES,
        custom: false,
      });
    }
  });

  it('uses a valid number from any country and tidies the separators', () => {
    expect(devNumbers('+96550000099')).toEqual({
      finance: '+96550000099',
      sales: SYNTHETIC_SALES,
      custom: true,
    });
    expect(devNumbers(' +44 7700-900 123 ').finance).toBe('+447700900123');
    expect(devNumbers('+1 (415) 555 0100').finance).toBe('+14155550100');
  });

  it('never gives Finance and Sales the same number', () => {
    const numbers = devNumbers(SYNTHETIC_SALES);
    expect(numbers.finance).toBe(SYNTHETIC_SALES);
    expect(numbers.sales).not.toBe(numbers.finance);
  });

  it('refuses a bad value without printing it', () => {
    for (const raw of [
      '0096550000099',
      '96550000099',
      '+0123456789',
      '+9655',
      '+96550000099x',
      '+9655000009912345678',
      'abc',
    ]) {
      let message = '';
      try {
        devNumbers(raw);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toBe('DEV_FINANCE_WHATSAPP_E164 must be an E.164 number');
      expect(message).not.toContain(raw);
    }
  });
});
