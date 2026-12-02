import { BadRequestException } from '@nestjs/common';
import {
  parseAt,
  parseObservation,
  parseOfferCost,
  parseOfferCreate,
  parseOfferPatch,
  parseOfferQuery,
  parseSupplierCreate,
  parseSupplierPatch,
} from './supplier-admin.input.js';

const ID = '00000000-0000-4000-8000-000000000001';
const AT = '2026-12-02T08:00:00.000Z';
const LATER = '2026-12-02T09:00:00.000Z';

const refused = (work: () => unknown) =>
  expect(work).toThrow(BadRequestException);

describe('supplier admin input', () => {
  it('parses suppliers', () => {
    expect(
      parseSupplierCreate({ code: 'SUP-1', nameAr: 'a', nameEn: 'b' }),
    ).toEqual({
      code: 'SUP-1',
      nameAr: 'a',
      nameEn: 'b',
    });
    for (const code of ['sup-1', 'S', '-S1', 'S 1', `S${'1'.repeat(64)}`]) {
      refused(() => parseSupplierCreate({ code, nameAr: 'a', nameEn: 'b' }));
    }
    refused(() =>
      parseSupplierCreate({
        code: 'SUP-1',
        nameAr: 'a',
        nameEn: 'b',
        status: 'ACTIVE',
      }),
    );
    refused(() =>
      parseSupplierCreate({
        code: 'SUP-1',
        nameAr: 'a',
        nameEn: 'b',
        contactPhone: '1',
      }),
    );
    expect(
      parseSupplierPatch({
        expectedUpdatedAt: AT,
        status: 'ACTIVE',
        contactEmail: null,
      }),
    ).toMatchObject({
      status: 'ACTIVE',
      contactEmail: null,
    });
    refused(() => parseSupplierPatch({ expectedUpdatedAt: AT }));
    refused(() => parseSupplierPatch({ expectedUpdatedAt: AT, status: 'X' }));
    refused(() =>
      parseSupplierPatch({ expectedUpdatedAt: '2026-12-02', nameEn: 'n' }),
    );
  });

  it('parses offers', () => {
    expect(
      parseOfferCreate({
        variantId: ID,
        externalSku: 'ABC-1',
        leadTimeDays: 0,
      }),
    ).toEqual({
      variantId: ID,
      externalSku: 'ABC-1',
      leadTimeDays: 0,
      minQuantity: 1,
      maxQuantity: null,
    });
    for (const leadTimeDays of [-1, 366, 1.5, '1', null]) {
      refused(() =>
        parseOfferCreate({ variantId: ID, externalSku: 'A', leadTimeDays }),
      );
    }
    refused(() =>
      parseOfferCreate({ variantId: ID, externalSku: '-A', leadTimeDays: 1 }),
    );
    refused(() =>
      parseOfferCreate({
        variantId: ID,
        externalSku: 'A',
        leadTimeDays: 1,
        minQuantity: 5,
        maxQuantity: 4,
      }),
    );
    expect(
      parseOfferCreate({
        variantId: ID,
        externalSku: 'A',
        leadTimeDays: 1,
        minQuantity: 5,
        maxQuantity: 5,
      }).maxQuantity,
    ).toBe(5);
    expect(
      parseOfferPatch({
        expectedUpdatedAt: AT,
        maxQuantity: null,
        active: true,
      }),
    ).toMatchObject({
      maxQuantity: null,
      active: true,
    });
    refused(() => parseOfferPatch({ expectedUpdatedAt: AT }));
    refused(() => parseOfferPatch({ expectedUpdatedAt: AT, active: 'yes' }));
    refused(() =>
      parseOfferPatch({
        expectedUpdatedAt: AT,
        minQuantity: 9,
        maxQuantity: 3,
      }),
    );
  });

  it('parses observations', () => {
    const good = {
      status: 'AVAILABLE',
      observedAt: AT,
      validUntil: LATER,
      operationKey: 'op-12345678',
    };
    expect(parseObservation(good).quantity).toBeNull();
    expect(
      parseObservation({ ...good, status: 'PARTIAL', quantity: 2 }).quantity,
    ).toBe(2);
    refused(() => parseObservation({ ...good, status: 'PARTIAL' }));
    refused(() => parseObservation({ ...good, quantity: 2 }));
    refused(() =>
      parseObservation({ ...good, status: 'PARTIAL', quantity: 0 }),
    );
    refused(() => parseObservation({ ...good, validUntil: AT }));
    refused(() =>
      parseObservation({ ...good, validUntil: '2026-12-02T08:00:00Z' }),
    );
    refused(() => parseObservation({ ...good, status: 'MAYBE' }));
    refused(() => parseObservation({ ...good, operationKey: 'short' }));
    refused(() => parseObservation({ ...good, sourceNote: 'n'.repeat(501) }));
    refused(() => parseObservation({ ...good, extra: 1 }));
  });

  it('parses costs, queries and the at time', () => {
    expect(parseOfferCost({ costFils: 5, validUntil: AT })).toEqual({
      costFils: 5,
      validUntil: new Date(AT),
    });
    refused(() => parseOfferCost({ costFils: 0, validUntil: AT }));
    refused(() => parseOfferCost({ costFils: 5 }));
    expect(parseOfferQuery({})).toEqual({ limit: 50, offset: 0 });
    for (const q of [
      { limit: '0' },
      { limit: '101' },
      { variantId: 'x' },
      { other: '1' },
    ]) {
      refused(() => parseOfferQuery(q));
    }
    expect(parseAt({})).toBeUndefined();
    expect(parseAt({ at: AT })).toEqual(new Date(AT));
    refused(() => parseAt({ at: 'yesterday' }));
    refused(() => parseAt({ at: '2026-12-02' }));
    refused(() => parseAt({ other: AT }));
  });
});
