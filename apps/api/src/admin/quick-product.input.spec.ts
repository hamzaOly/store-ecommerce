import {
  nextFree,
  nextSku,
  parseQuickProduct,
  skuPrefix,
  slugBase,
} from './quick-product.input.js';

const KEY = '0194a9a2-7c1e-7000-8000-000000000001';
const CAT = '0194a9a2-7c1e-7000-8000-000000000002';

describe('quick product input', () => {
  it('makes a slug from the English name', () => {
    expect(slugBase('  Blue T-Shirt (XL)! ')).toBe('blue-t-shirt-xl');
    expect(slugBase('Café Crème')).toBe('cafe-creme');
    expect(slugBase('قميص')).toBe('item');
    expect(slugBase('a'.repeat(200)).length).toBe(80);
  });

  it('adds a number when the slug is taken', () => {
    expect(nextFree('shirt', [])).toBe('shirt');
    expect(nextFree('shirt', ['shirt', 'shirt-2'])).toBe('shirt-3');
  });

  it('numbers SKUs per category', () => {
    expect(skuPrefix('mens-fashion')).toBe('MEN');
    expect(skuPrefix('x')).toBe('ITM');
    expect(nextSku('MEN', [])).toBe('MEN-0001');
    expect(nextSku('MEN', ['MEN-0009', 'MEN-0002', 'MENX-0100'])).toBe(
      'MEN-0010',
    );
  });

  it('accepts a full body and fills empty descriptions', () => {
    expect(
      parseQuickProduct({
        requestKey: KEY,
        categoryId: CAT,
        nameAr: ' قميص ',
        nameEn: 'Shirt',
        amountFils: 2500,
        quantity: 0,
      }),
    ).toEqual({
      requestKey: KEY,
      categoryId: CAT,
      nameAr: 'قميص',
      nameEn: 'Shirt',
      descriptionAr: '',
      descriptionEn: '',
      amountFils: 2500,
      amountUsdCents: null,
      quantity: 0,
    });
  });

  it('refuses unknown fields and bad numbers', () => {
    const ok = {
      requestKey: KEY,
      categoryId: CAT,
      nameAr: 'ا',
      nameEn: 'b',
      amountFils: 1,
      quantity: 1,
    };
    for (const bad of [
      { ...ok, sku: 'X' },
      { ...ok, amountFils: 0 },
      { ...ok, quantity: 10_000_000 },
      { ...ok, quantity: '3' },
      { ...ok, nameEn: '' },
    ]) {
      expect(() => parseQuickProduct(bad)).toThrow();
    }
  });
});
