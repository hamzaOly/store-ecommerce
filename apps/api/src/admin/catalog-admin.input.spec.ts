import { BadRequestException } from '@nestjs/common';
import {
  attributes,
  isUuid,
  parseCategoryCreate,
  parseCategoryPatch,
  parseProductCreate,
  parseProductPatch,
  parseProductQuery,
  parseVariantCreate,
  parseVariantPatch,
} from './catalog-admin.input.js';

const AT = '2026-12-02T08:00:00.123Z';
const ID = '00000000-0000-4000-8000-000000000001';

const refused = (work: () => unknown) =>
  expect(work).toThrow(BadRequestException);

describe('catalog admin input', () => {
  it('recognises UUIDs', () => {
    expect(isUuid(ID)).toBe(true);
    for (const value of ['', 'x', 5, null, `${ID}0`, ID.replace(/-/g, '')]) {
      expect(isUuid(value)).toBe(false);
    }
  });

  it('parses a category and refuses anything else', () => {
    expect(
      parseCategoryCreate({ slug: 'a-b', nameAr: 'x', nameEn: 'y' }),
    ).toEqual({ slug: 'a-b', nameAr: 'x', nameEn: 'y', parentId: null });
    expect(
      parseCategoryCreate({
        slug: 'a',
        nameAr: 'x',
        nameEn: 'y',
        parentId: ID,
      }).parentId,
    ).toBe(ID);
    for (const slug of ['A', 'a_b', '-a', 'a-', 'a--b', '', 'a'.repeat(121)]) {
      refused(() => parseCategoryCreate({ slug, nameAr: 'x', nameEn: 'y' }));
    }
    refused(() => parseCategoryCreate(null));
    refused(() => parseCategoryCreate('text'));
    refused(() =>
      parseCategoryCreate({ slug: 'a', nameAr: 'x', nameEn: 'y', id: ID }),
    );
  });

  it('needs an exact ISO time and at least one field for an update', () => {
    expect(parseCategoryPatch({ expectedUpdatedAt: AT, nameEn: 'n' })).toEqual({
      expectedUpdatedAt: new Date(AT),
      nameEn: 'n',
    });
    expect(
      parseCategoryPatch({ expectedUpdatedAt: AT, parentId: null }).parentId,
    ).toBeNull();
    refused(() => parseCategoryPatch({ expectedUpdatedAt: AT }));
    refused(() => parseCategoryPatch({ nameEn: 'n' }));
    for (const at of ['2026-12-02', 'x', 5, '2026-12-02T08:00:00Z', null]) {
      refused(() => parseCategoryPatch({ expectedUpdatedAt: at, nameEn: 'n' }));
    }
    refused(() =>
      parseCategoryPatch({ expectedUpdatedAt: AT, parentId: 'nope' }),
    );
  });

  it('parses products with defaults and limits', () => {
    const made = parseProductCreate({
      categoryId: ID,
      slug: 'p',
      nameAr: 'x',
      nameEn: 'y',
    });
    expect(made.descriptionAr).toBe('');
    expect(
      parseProductCreate({
        categoryId: ID,
        slug: 'p',
        nameAr: 'x',
        nameEn: 'y',
        descriptionEn: 'd'.repeat(10000),
      }).descriptionEn,
    ).toHaveLength(10000);
    refused(() =>
      parseProductCreate({
        categoryId: ID,
        slug: 'p',
        nameAr: 'x',
        nameEn: 'y',
        descriptionEn: 'd'.repeat(10001),
      }),
    );
    refused(() => parseProductCreate({ slug: 'p', nameAr: 'x', nameEn: 'y' }));
    expect(
      parseProductPatch({ expectedUpdatedAt: AT, descriptionAr: '' })
        .descriptionAr,
    ).toBe('');
    refused(() => parseProductPatch({ expectedUpdatedAt: AT }));
  });

  it('parses variants and attributes', () => {
    expect(
      parseVariantCreate({ sku: 'AB-1', fulfillmentMode: 'HYBRID' }),
    ).toEqual({ sku: 'AB-1', fulfillmentMode: 'HYBRID', attributes: {} });
    for (const sku of [
      'a',
      'A',
      '-A1',
      'AB_1',
      'ab-1',
      'Ab-1',
      `A${'1'.repeat(64)}`,
    ]) {
      refused(() => parseVariantCreate({ sku, fulfillmentMode: 'HYBRID' }));
    }
    refused(() => parseVariantCreate({ sku: 'AB-1', fulfillmentMode: 'ANY' }));
    expect(
      parseVariantPatch({ expectedUpdatedAt: AT, fulfillmentMode: 'WAREHOUSE' })
        .fulfillmentMode,
    ).toBe('WAREHOUSE');
    refused(() => parseVariantPatch({ expectedUpdatedAt: AT }));
    expect(attributes({ attributes: { size: 'L', weight: 2.5 } })).toEqual({
      size: 'L',
      weight: 2.5,
    });
    const many = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`k${i}`, 'v']),
    );
    expect(Object.keys(attributes({ attributes: many }))).toHaveLength(20);
    refused(() => attributes({ attributes: { ...many, k20: 'v' } }));
    for (const bad of [
      null,
      [],
      'x',
      { Bad: 'x' },
      { a: '' },
      { a: 'x'.repeat(101) },
      { a: null },
      { a: true },
      { a: Number.NaN },
      { a: { b: 1 } },
    ]) {
      refused(() => attributes({ attributes: bad }));
    }
  });

  it('parses product list queries', () => {
    expect(parseProductQuery({})).toEqual({ limit: 50, offset: 0 });
    expect(
      parseProductQuery({
        status: 'ARCHIVED',
        categoryId: ID,
        q: 'x',
        limit: '100',
        offset: '20',
      }),
    ).toEqual({
      status: 'ARCHIVED',
      categoryId: ID,
      q: 'x',
      limit: 100,
      offset: 20,
    });
    for (const query of [
      { limit: '0' },
      { limit: '101' },
      { limit: '1.5' },
      { offset: '-1' },
      { status: 'NOPE' },
      { categoryId: 'x' },
      { q: '' },
      { q: 'x'.repeat(65) },
      { q: ['a'] },
      { other: '1' },
    ]) {
      refused(() => parseProductQuery(query));
    }
  });
});
