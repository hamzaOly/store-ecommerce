import { act, fireEvent, screen } from '@testing-library/react';
import type { ProductDetail, ProductPage, Cart } from '../api';
import { renderAt } from '../test/render';
import { withBase, withoutBase } from './flag';
import { answer, startDemo, type Snapshot } from './server';

function product(
  slug: string,
  category: string,
  prices: number[],
  available = true,
): ProductDetail {
  return {
    currency: 'JOD',
    slug,
    nameAr: slug === 'bag' ? 'حقيبة أنيقة' : `منتج ${slug}`,
    nameEn: `Item ${slug}`,
    descriptionAr: '',
    descriptionEn: '',
    category: { slug: category, nameAr: category, nameEn: category },
    images: [{ id: `${slug}-1.jpg`, variantId: null }],
    variants: prices.map((priceFils, i) => ({
      id: `${slug}-${i}`,
      attributes: {},
      priceFils,
      available,
    })),
  };
}

const JOD = [
  product('bag', 'bags', [5000]),
  product('shirt', 'men', [3000, 2000]),
  product('sold', 'men', [9000], false),
  ...Array.from({ length: 30 }, (_, i) => product(`x${i}`, 'misc', [100 + i])),
];
const CATEGORY = { nameAr: 'صنف', coverSlug: null, coverImageId: null };
const DATA: Snapshot = {
  categories: [
    { ...CATEGORY, slug: 'fashion', parentSlug: null, nameEn: 'Fashion' },
    { ...CATEGORY, slug: 'men', parentSlug: 'fashion', nameEn: 'Men' },
    { ...CATEGORY, slug: 'bags', parentSlug: 'fashion', nameEn: 'Bags' },
    { ...CATEGORY, slug: 'misc', parentSlug: null, nameEn: 'Misc' },
  ],
  products: {
    JOD,
    USD: [{ ...product('bag', 'bags', [705]), currency: 'USD' }],
  },
};

const list = (query: string) =>
  answer(DATA, 'GET', `/catalog/products?${query}`, undefined)
    .body as ProductPage;
const put = (id: string, quantity: number, currency = 'JOD') =>
  answer(DATA, 'PUT', `/cart/items/${id}?currency=${currency}`, { quantity });
const cart = (currency: string) =>
  answer(DATA, 'GET', `/cart?currency=${currency}`, undefined).body as Cart;

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('demo answers', () => {
  it('pages, filters by category tree and sorts', () => {
    expect(list('sort=newest&page=1')).toMatchObject({ total: 33, page: 1 });
    expect(list('sort=newest&page=1').items).toHaveLength(24);
    expect(list('sort=newest&page=2').items).toHaveLength(9);
    const slugs = (sort: string) =>
      list(`category=fashion&sort=${sort}`).items.map((i) => i.slug);
    expect(slugs('newest')).toEqual(['bag', 'shirt', 'sold']);
    expect(slugs('price_asc')).toEqual(['shirt', 'bag', 'sold']);
    expect(slugs('price_desc')).toEqual(['sold', 'bag', 'shirt']);
    expect(list('category=none').total).toBe(0);
  });

  it('searches both languages and folds Arabic letters', () => {
    expect(list('q=ITEM+BAG').items.map((i) => i.slug)).toEqual(['bag']);
    const q = encodeURIComponent('حقيبه انيقة');
    expect(list(`q=${q}`).items.map((i) => i.slug)).toEqual(['bag']);
  });

  it('builds the card from the variants', () => {
    const [bag, shirt, sold] = list('category=fashion').items;
    expect(bag).toMatchObject({ singleVariantId: 'bag-0', available: true });
    expect(shirt).toMatchObject({ singleVariantId: null, priceFils: 2000 });
    expect(sold?.available).toBe(false);
  });

  it('keeps the cart and prices it per currency', () => {
    expect(put('bag-0', 2).body).toMatchObject({
      itemCount: 2,
      subtotalFils: 10000,
    });
    expect(cart('USD')).toMatchObject({ itemCount: 2, subtotalFils: 1410 });
    put('shirt-0', 1);
    expect(cart('USD').lines[1]).toMatchObject({ purchasable: false });
    expect(put('sold-0', 1)).toMatchObject({
      status: 409,
      body: { error: 'unavailable' },
    });
    answer(DATA, 'DELETE', '/cart/items/bag-0', {});
    expect(cart('JOD')).toMatchObject({ itemCount: 1, subtotalFils: 3000 });
  });

  it('ignores a broken saved cart', () => {
    window.localStorage.setItem('store.demoCart', '[null,{"quantity":99}]');
    expect(cart('JOD').lines).toEqual([]);
  });

  it('has no session and no server routes', () => {
    expect(answer(DATA, 'GET', '/auth/session', undefined).status).toBe(401);
    expect(answer(DATA, 'POST', '/checkout', {}).status).toBe(404);
    expect(
      answer(DATA, 'GET', '/catalog/products/none', undefined).status,
    ).toBe(404);
  });
});

describe('demo base path', () => {
  it('adds and removes the base', () => {
    expect(withBase('/?q=a', '/shop')).toBe('/shop/?q=a');
    expect(withoutBase('/shop/p/bag', '/shop')).toBe('/p/bag');
    expect(withoutBase('/shop/', '/shop')).toBe('/');
    expect(withoutBase('/shop', '/shop')).toBe('/');
    expect(withoutBase('/shopping', '/shop')).toBe('/shopping');
    expect(withoutBase('/p/bag', '')).toBe('/p/bag');
  });
});

it('runs the store on the snapshot', async () => {
  const real = vi.fn(() => Promise.resolve(Response.json(DATA)));
  vi.stubGlobal('fetch', real);
  startDemo('/shop/');
  renderAt('/?category=bags', 'en');
  const add = await screen.findByRole('button', { name: 'Add to cart' });
  await act(async () => {
    fireEvent.click(add);
    await Promise.resolve();
  });
  expect(await screen.findByTestId('cart-count')).toHaveTextContent('1');
  expect(real).toHaveBeenCalledTimes(1);
  expect(real).toHaveBeenCalledWith('/shop/catalog.json');
});
