import { BadRequestException } from '@nestjs/common';
import { MAX_FILS, parseAmount } from './pricing-admin.input.js';

const refused = (work: () => unknown) =>
  expect(work).toThrow(BadRequestException);

describe('pricing admin input', () => {
  it('accepts whole fils within the limits', () => {
    expect(parseAmount({ amountFils: 1 }, 'amountFils')).toBe(1);
    expect(parseAmount({ costFils: MAX_FILS }, 'costFils')).toBe(MAX_FILS);
    expect(parseAmount({ amountFils: 2500 }, 'amountFils')).toBe(2500);
  });

  it('refuses zero, negatives, fractions, text, big numbers and extra fields', () => {
    for (const value of [
      0,
      -1,
      1.5,
      '5',
      null,
      undefined,
      MAX_FILS + 1,
      Number.NaN,
      Infinity,
    ]) {
      refused(() => parseAmount({ amountFils: value }, 'amountFils'));
    }
    refused(() => parseAmount({ costFils: 5 }, 'amountFils'));
    refused(() => parseAmount({ amountFils: 5 }, 'costFils'));
    refused(() =>
      parseAmount({ amountFils: 5, currency: 'USD' }, 'amountFils'),
    );
    refused(() => parseAmount(null, 'amountFils'));
    refused(() => parseAmount([], 'amountFils'));
  });
});
