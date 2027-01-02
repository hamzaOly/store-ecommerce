import { amountText, parseCurrency } from './currency.js';

describe('currency', () => {
  it('writes minor units with the right number of decimals', () => {
    expect(amountText(12_345, 'JOD')).toBe('12.345');
    expect(amountText(12_345, 'USD')).toBe('123.45');
    expect(amountText(5, 'JOD')).toBe('0.005');
    expect(amountText(5, 'USD')).toBe('0.05');
    expect(amountText(-1250, 'USD')).toBe('-12.50');
    expect(() => amountText(1, 'EUR')).toThrow(RangeError);
  });

  it('defaults to the dinar and refuses anything else', () => {
    expect(parseCurrency(undefined)).toBe('JOD');
    expect(parseCurrency('USD')).toBe('USD');
    for (const bad of ['usd', 'EUR', '', null, 5, ['USD']]) {
      expect(() => parseCurrency(bad)).toThrow();
    }
  });
});
