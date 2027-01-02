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
    expect(devNumbers('+962790000099')).toEqual({
      finance: '+962790000099',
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
      '00962790000099',
      '962790000099',
      '+0123456789',
      '+96279',
      '+962790000099x',
      '+9627900009912345678',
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
