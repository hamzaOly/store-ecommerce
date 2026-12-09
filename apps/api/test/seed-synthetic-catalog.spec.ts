import {
  CATEGORIES,
  DEMO_CATEGORY,
  items,
} from '../scripts/seed-synthetic-catalog.ts';

const OWNER_SET = [
  'mens-fashion',
  'womens-fashion',
  'kids-fashion',
  'shoes-bags',
  'accessories-watches',
  'beauty-fragrance',
  'home-kitchen',
  'electronics-mobile',
  'toys-baby',
  'sports',
  'gifts-misc',
];

describe('synthetic catalog seed data', () => {
  it('uses the store categories and no old demo categories', () => {
    expect(CATEGORIES.map((c) => c.slug)).toEqual(OWNER_SET);
    for (const c of CATEGORIES) {
      expect(c.slug).not.toMatch(/^demo-/);
      expect(c.ar).not.toBe('');
      expect(c.en).not.toBe('');
    }
  });

  it('puts every product in a category that exists', () => {
    const known = new Set(CATEGORIES.map((c) => c.slug));
    const list = items();
    expect(list).toHaveLength(30);
    for (const item of list) {
      expect(known.has(item.category)).toBe(true);
      expect(item.category).toBe(DEMO_CATEGORY);
    }
  });

  it('keeps the product slugs the browser tests use', () => {
    const slugs = items().map((i) => i.slug);
    expect(slugs).toContain('demo-arabic-coffee');
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
