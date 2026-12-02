import { BadRequestException } from '@nestjs/common';
import { parseMovement, parseStockQuery } from './inventory-admin.input.js';

const ID = '00000000-0000-4000-8000-000000000001';
const GOOD = {
  variantId: ID,
  locationId: ID,
  reason: 'RECEIPT',
  delta: 5,
  operationKey: 'op-12345678',
};

const refused = (work: () => unknown) =>
  expect(work).toThrow(BadRequestException);

describe('inventory admin input', () => {
  it('parses a movement', () => {
    expect(parseMovement(GOOD)).toEqual({ ...GOOD, note: null });
    expect(
      parseMovement({
        ...GOOD,
        reason: 'ADJUSTMENT',
        delta: -1_000_000,
        note: 'x',
      }),
    ).toMatchObject({ delta: -1_000_000, note: 'x' });
    expect(parseMovement({ ...GOOD, note: null }).note).toBeNull();
  });

  it('refuses bad reasons, deltas, keys and notes', () => {
    for (const reason of ['SALE', 'RESERVE', 'RELEASE', 'receipt', '']) {
      refused(() => parseMovement({ ...GOOD, reason }));
    }
    for (const delta of [0, 1.5, '5', null, 1_000_001, Number.NaN]) {
      refused(() => parseMovement({ ...GOOD, delta }));
    }
    refused(() => parseMovement({ ...GOOD, delta: -1 }));
    refused(() => parseMovement({ ...GOOD, reason: 'INITIAL', delta: -1 }));
    for (const operationKey of [
      'short',
      'has space key',
      'k'.repeat(129),
      '',
    ]) {
      refused(() => parseMovement({ ...GOOD, operationKey }));
    }
    expect(
      parseMovement({ ...GOOD, operationKey: 'k'.repeat(128) }),
    ).toBeTruthy();
    refused(() => parseMovement({ ...GOOD, note: '' }));
    refused(() => parseMovement({ ...GOOD, note: 'n'.repeat(501) }));
    refused(() => parseMovement({ ...GOOD, variantId: 'x' }));
    refused(() => parseMovement({ ...GOOD, extra: 1 }));
    refused(() => parseMovement(null));
  });

  it('parses stock queries', () => {
    const allowed = ['variantId', 'locationId', 'limit', 'offset'];
    expect(parseStockQuery({}, allowed)).toEqual({ limit: 50, offset: 0 });
    expect(
      parseStockQuery({ variantId: ID, limit: '100', offset: '5' }, allowed),
    ).toEqual({ variantId: ID, limit: 100, offset: 5 });
    for (const query of [
      { limit: '0' },
      { limit: '101' },
      { offset: '-1' },
      { variantId: 'x' },
      { inventoryId: ID },
      { other: '1' },
    ]) {
      refused(() => parseStockQuery(query, allowed));
    }
  });
});
