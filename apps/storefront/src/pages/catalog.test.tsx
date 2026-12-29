import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { imageUrl, type ProductDetail, type ProductPage } from '../api';
import { formatMoney } from '../i18n/money';
import { parseList, parseRoute } from '../router';
import { mockApi, renderAt } from '../test/render';

const NO_COVER = { coverSlug: null, coverImageId: null };
const CATEGORIES = [
  {
    slug: 'drinks',
    parentSlug: null,
    nameAr: 'مشروبات',
    nameEn: 'Drinks',
    ...NO_COVER,
  },
  {
    slug: 'coffee',
    parentSlug: 'drinks',
    nameAr: 'قهوة',
    nameEn: 'Coffee',
    ...NO_COVER,
  },
];

function page(total: number, pageNo = 1): ProductPage {
  return {
    currency: 'JOD',
    items: [
      {
        slug: 'arabic-coffee',
        nameAr: 'قهوة عربية',
        nameEn: 'Arabic coffee',
        priceFils: 1250,
        available: true,
        imageId: null,
        singleVariantId: null,
      },
      {
        slug: 'green-tea',
        nameAr: 'شاي أخضر',
        nameEn: 'Green tea',
        priceFils: 3000,
        available: false,
        imageId: null,
        singleVariantId: 'gt1',
      },
    ],
    page: pageNo,
    pageSize: 24,
    total,
  };
}

const DETAIL: ProductDetail = {
  currency: 'JOD',
  slug: 'arabic-coffee',
  nameAr: 'قهوة عربية',
  nameEn: 'Arabic coffee',
  descriptionAr: 'بن محمص',
  descriptionEn: 'Roasted beans',
  category: { slug: 'coffee', nameAr: 'قهوة', nameEn: 'Coffee' },
  images: [],
  variants: [
    {
      id: 'v1',
      attributes: { size: '250g' },
      priceFils: 1250,
      available: true,
    },
    {
      id: 'v2',
      attributes: { size: '1kg' },
      priceFils: 4500,
      available: false,
    },
  ],
};

function standardApi(total = 2) {
  return mockApi((url) => {
    if (url.pathname === '/api/catalog/categories') {
      return { body: CATEGORIES };
    }
    if (url.pathname === '/api/catalog/products') {
      return { body: page(total, Number(url.searchParams.get('page'))) };
    }
    if (url.pathname === '/api/catalog/products/arabic-coffee') {
      return { body: DETAIL };
    }
    return undefined;
  });
}

const productCalls = (calls: string[]) =>
  calls.filter((c) => c.startsWith('/api/catalog/products?'));

describe('route parsing', () => {
  it('maps paths and cleans query values', () => {
    expect(parseRoute('/', '')).toEqual({
      name: 'list',
      query: { q: undefined, category: undefined, sort: 'newest', page: 1 },
    });
    expect(parseRoute('/p/arabic-coffee', '')).toEqual({
      name: 'product',
      slug: 'arabic-coffee',
    });
    expect(parseRoute('/p/Bad_Slug', '')).toEqual({ name: 'notFound' });
    expect(parseRoute('/admin', '')).toEqual({ name: 'notFound' });
    expect(parseList('?sort=evil&page=-3&category=../x&q=%20%20')).toEqual({
      q: undefined,
      category: undefined,
      sort: 'newest',
      page: 1,
    });
  });
});

describe('catalog page', () => {
  it('lists products with JOD prices and availability in Arabic', async () => {
    const calls = standardApi();
    renderAt('/');
    const coffee = await screen.findByRole('link', { name: /قهوة عربية/ });
    expect(coffee).toHaveAttribute('href', '/p/arabic-coffee');
    expect(coffee).toHaveTextContent(/1[.,٫]250/);
    expect(screen.getByRole('link', { name: /شاي أخضر/ })).toHaveTextContent(
      'غير متوفر',
    );
    expect(coffee).not.toHaveTextContent('غير متوفر');
    expect(within(coffee).getByTestId('price').textContent).toBe(
      formatMoney(1250, 'JOD', 'ar'),
    );
    const parts = [...within(coffee).getByTestId('price').children];
    const currency = parts.filter((p) => /د\.أ/.test(p.textContent ?? ''));
    expect(currency).toHaveLength(1);
    expect(currency[0]).toHaveClass('text-caption');
    for (const part of parts.filter((p) => !currency.includes(p))) {
      expect(part).not.toHaveClass('text-caption');
    }
    expect(within(coffee).getByTestId('image')).not.toHaveClass('opacity-50');
    expect(
      within(screen.getByRole('link', { name: /شاي أخضر/ })).getByTestId(
        'image',
      ),
    ).toHaveClass('opacity-50');
    expect(screen.getByText('2 منتج')).toBeInTheDocument();
    expect(productCalls(calls)).toEqual([
      '/api/catalog/products?sort=newest&page=1',
    ]);
  });

  it('searches, filters by category and sorts through the URL', async () => {
    const calls = standardApi();
    renderAt('/');
    await screen.findByRole('link', { name: /قهوة عربية/ });
    fireEvent.change(screen.getByRole('searchbox', { name: 'ابحث عن منتج' }), {
      target: { value: '  قهوة  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بحث' }));
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'نتائج البحث عن «قهوة»',
      }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'الأصناف' });
    fireEvent.click(await within(nav).findByRole('link', { name: 'مشروبات' }));
    fireEvent.click(await within(nav).findByRole('link', { name: 'قهوة' }));
    await waitFor(() =>
      expect(window.location.search).toContain('category=coffee'),
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'الترتيب' }), {
      target: { value: 'price_desc' },
    });
    await waitFor(() =>
      expect(productCalls(calls).at(-1)).toBe(
        `/api/catalog/products?q=${encodeURIComponent('قهوة')}&category=coffee&sort=price_desc&page=1`,
      ),
    );
    expect(window.location.search).toBe(
      `?q=${encodeURIComponent('قهوة')}&category=coffee&sort=price_desc`,
    );
    expect(within(nav).getByRole('link', { name: 'قهوة' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows the category bar on other pages with fresh links', async () => {
    standardApi();
    renderAt('/p/arabic-coffee');
    const nav = screen.getByRole('navigation', { name: 'الأصناف' });
    const drinks = await within(nav).findByRole('link', { name: 'مشروبات' });
    expect(drinks).toHaveAttribute('href', '/?category=drinks');
    expect(
      within(nav).getByRole('link', { name: 'كل المنتجات' }),
    ).toHaveAttribute('href', '/');
    for (const link of within(nav).getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }
    expect(screen.queryByTestId('subcategories')).toBeNull();
  });

  it('opens a second row for a parent and marks the path', async () => {
    standardApi();
    renderAt('/?q=x&category=coffee&sort=price_asc');
    const nav = screen.getByRole('navigation', { name: 'الأصناف' });
    const coffee = await within(nav).findByRole('link', { name: 'قهوة' });
    expect(coffee).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'مشروبات' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const allDrinks = within(nav).getByRole('link', { name: 'كل مشروبات' });
    expect(allDrinks).not.toHaveAttribute('aria-current');
    expect(allDrinks).toHaveAttribute(
      'href',
      '/?q=x&category=drinks&sort=price_asc',
    );
    expect(
      within(nav).getByRole('link', { name: 'كل المنتجات' }),
    ).toHaveAttribute('href', '/?q=x&sort=price_asc');
    fireEvent.click(allDrinks);
    await waitFor(() =>
      expect(
        within(nav).getByRole('link', { name: 'كل مشروبات' }),
      ).toHaveAttribute('aria-current', 'page'),
    );
    expect(within(nav).getByRole('link', { name: 'قهوة' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('hides the second row when nothing below is chosen', async () => {
    standardApi();
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'الأصناف' });
    await within(nav).findByRole('link', { name: 'مشروبات' });
    expect(screen.queryByTestId('subcategories')).toBeNull();
    expect(
      within(nav).getByRole('link', { name: 'كل المنتجات' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('keeps the bar in place while categories load', () => {
    mockApi((url) =>
      url.pathname === '/api/catalog/categories'
        ? { body: CATEGORIES, wait: new Promise<void>(() => undefined) }
        : undefined,
    );
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'الأصناف' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['كل المنتجات']);
  });

  it('pages through results and goes back with the browser', async () => {
    const calls = standardApi(30);
    renderAt('/');
    const pages = await screen.findByRole('navigation', { name: 'الصفحات' });
    expect(within(pages).queryByRole('link', { name: 'السابق' })).toBeNull();
    expect(within(pages).getByText('صفحة 1 من 2')).toBeInTheDocument();
    fireEvent.click(within(pages).getByRole('link', { name: 'التالي' }));
    await waitFor(() =>
      expect(productCalls(calls).at(-1)).toBe(
        '/api/catalog/products?sort=newest&page=2',
      ),
    );
    expect(await screen.findByText('صفحة 2 من 2')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'التالي' })).toBeNull();
    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(await screen.findByText('صفحة 1 من 2')).toBeInTheDocument();
  });

  it('shows an error with a working retry and an empty state', async () => {
    let fail = true;
    mockApi((url) => {
      if (url.pathname === '/api/catalog/categories') {
        return { body: [] };
      }
      if (url.pathname === '/api/catalog/products') {
        return fail
          ? { status: 503, body: { error: 'unavailable' } }
          : { body: { items: [], page: 1, pageSize: 24, total: 0 } };
      }
      return undefined;
    });
    renderAt('/', 'en');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The products could not be loaded.');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('No matching products.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('shows loading, not the previous page, while the next page loads', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockApi((url) => {
      if (url.pathname === '/api/catalog/categories') {
        return { body: [] };
      }
      if (url.pathname === '/api/catalog/products') {
        const n = Number(url.searchParams.get('page'));
        return n === 2
          ? { body: page(30, 2), wait: gate }
          : { body: page(30, 1) };
      }
      return undefined;
    });
    renderAt('/');
    const next = await screen.findByRole('link', { name: 'التالي' });
    fireEvent.click(next);
    expect(await screen.findByText('جارٍ التحميل…')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /قهوة عربية/ })).toBeNull();
    release();
    expect(await screen.findByText('صفحة 2 من 2')).toBeInTheDocument();
  });

  it('leaves modifier clicks to the browser', async () => {
    standardApi();
    renderAt('/');
    const coffee = await screen.findByRole('link', { name: /قهوة عربية/ });
    const plain = fireEvent.click(coffee, { ctrlKey: true });
    expect(plain).toBe(true);
    expect(window.location.pathname).toBe('/');
    expect(fireEvent.click(coffee, { metaKey: true })).toBe(true);
    expect(fireEvent.click(coffee, { button: 1 })).toBe(true);
    expect(window.location.pathname).toBe('/');
  });
});

describe('product page', () => {
  it('shows variants, prices and availability, and moves focus to the title', async () => {
    standardApi();
    renderAt('/', 'en');
    const list = await screen.findByRole('heading', {
      level: 1,
      name: 'All products',
    });
    expect(list).not.toHaveFocus();
    fireEvent.click(await screen.findByRole('link', { name: /Arabic coffee/ }));
    const title = await screen.findByRole('heading', {
      level: 1,
      name: 'Arabic coffee',
    });
    await waitFor(() => expect(title).toHaveFocus());
    expect(screen.getByText('Roasted beans')).toBeInTheDocument();
    expect(screen.getByTestId('price').textContent).toBe(
      formatMoney(1250, 'JOD', 'en'),
    );
    expect(screen.getByText('Available')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '1kg' }));
    expect(screen.getByTestId('price').textContent).toBe(
      formatMoney(4500, 'JOD', 'en'),
    );
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Coffee' })).toHaveAttribute(
      'href',
      '/?category=coffee',
    );
  });

  it('prints the chosen variant price as one string and colours the stock word', async () => {
    standardApi();
    renderAt('/p/arabic-coffee');
    await screen.findByRole('heading', { level: 1, name: 'قهوة عربية' });
    expect(screen.getByTestId('price').textContent).toBe(
      formatMoney(1250, 'JOD', 'ar'),
    );
    expect(screen.getByTestId('stock')).toHaveTextContent('متوفر');
    expect(screen.getByTestId('stock')).toHaveClass('text-success');
    expect(screen.getByRole('button', { name: 'أضف إلى السلة' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: '1kg' }));
    expect(screen.getByTestId('price').textContent).toBe(
      formatMoney(4500, 'JOD', 'ar'),
    );
    expect(screen.getByTestId('stock')).toHaveTextContent('غير متوفر');
    expect(screen.getByTestId('stock')).toHaveClass('text-subtle');
    expect(screen.getByTestId('stock')).not.toHaveClass('text-success');
    expect(screen.queryByRole('button', { name: 'أضف إلى السلة' })).toBeNull();
  });

  it('shows the not-found page for an unknown product or path', async () => {
    standardApi();
    renderAt('/p/missing-item', 'en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
    renderAt('/nowhere', 'en');
    expect(
      screen.getAllByRole('heading', { level: 1, name: 'Page not found' })
        .length,
    ).toBeGreaterThan(0);
  });
});

describe('site header search', () => {
  it('searches from any page and starts a fresh list', async () => {
    const calls = standardApi();
    renderAt('/p/arabic-coffee');
    await screen.findByRole('heading', { level: 1, name: 'قهوة عربية' });
    expect(screen.queryByTestId('cart-count')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'ابحث عن منتج' }), {
      target: { value: ' شاي ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بحث' }));
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'نتائج البحث عن «شاي»',
      }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe(`?q=${encodeURIComponent('شاي')}`);
    expect(productCalls(calls).at(-1)).toBe(
      `/api/catalog/products?q=${encodeURIComponent('شاي')}&sort=newest&page=1`,
    );
  });

  it('keeps category and sort when searching the list', async () => {
    standardApi();
    renderAt('/?category=coffee&sort=price_asc&page=2');
    await screen.findByRole('link', { name: /قهوة عربية/ });
    fireEvent.change(screen.getByRole('searchbox', { name: 'ابحث عن منتج' }), {
      target: { value: 'بن' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بحث' }));
    await waitFor(() =>
      expect(window.location.search).toBe(
        `?q=${encodeURIComponent('بن')}&category=coffee&sort=price_asc`,
      ),
    );
  });

  it('clears the text without leaving the page', async () => {
    standardApi();
    renderAt('/?q=tea');
    const box = screen.getByRole('searchbox', { name: 'ابحث عن منتج' });
    expect(box).toHaveValue('tea');
    fireEvent.click(screen.getByRole('button', { name: 'امسح البحث' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
    expect(window.location.search).toBe('?q=tea');
    expect(
      screen.queryByRole('button', { name: 'امسح البحث' }),
    ).not.toBeInTheDocument();
  });
});

describe('product pictures', () => {
  const serve = (images: { id: string; variantId: string | null }[]) =>
    mockApi((url) => {
      if (url.pathname === '/api/catalog/categories') {
        return { body: CATEGORIES };
      }
      if (url.pathname === '/api/catalog/products') {
        const base = page(2);
        return {
          body: {
            ...base,
            items: base.items.map((item, i) => ({
              ...item,
              imageId: i === 0 ? 'img-1' : null,
            })),
          },
        };
      }
      if (url.pathname === '/api/catalog/products/arabic-coffee') {
        return { body: { ...DETAIL, images } };
      }
      return undefined;
    });
  const three = [
    { id: 'p1', variantId: null },
    { id: 'p2', variantId: null },
    { id: 'p3', variantId: 'v1' },
  ];

  it('builds an encoded image address', () => {
    expect(imageUrl('arabic-coffee', 'img-1')).toBe(
      '/api/catalog/products/arabic-coffee/images/img-1',
    );
    expect(imageUrl('a b', 'x/y')).toBe(
      '/api/catalog/products/a%20b/images/x%2Fy',
    );
  });

  it('shows a card image only when the product has one', async () => {
    serve([]);
    renderAt('/');
    const coffee = await screen.findByRole('link', { name: /قهوة عربية/ });
    const img = within(coffee).getByTestId('image').querySelector('img');
    expect(img).toHaveAttribute(
      'src',
      '/api/catalog/products/arabic-coffee/images/img-1',
    );
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('loading', 'lazy');
    const tea = screen.getByRole('link', { name: /شاي أخضر/ });
    expect(within(tea).getByTestId('image').querySelector('img')).toBeNull();
    expect(within(coffee).getByTestId('image')).toHaveClass('bg-surface');
    expect(within(tea).getByTestId('image')).toHaveClass('bg-muted');
  });

  it('shows the first picture large and switches with the thumbnails', async () => {
    serve(three);
    renderAt('/p/arabic-coffee');
    const main = await screen.findByRole('img', { name: 'قهوة عربية' });
    expect(main).toHaveAttribute(
      'src',
      '/api/catalog/products/arabic-coffee/images/p1',
    );
    expect(main).toHaveAttribute('fetchpriority', 'high');
    const thumbs = screen.getAllByRole('button', { name: /^صورة \d من 3$/ });
    expect(thumbs).toHaveLength(3);
    for (const thumb of thumbs) {
      expect(thumb).toHaveClass('bg-surface');
    }
    expect(thumbs.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'صورة 3 من 3' }));
    expect(screen.getByRole('img', { name: 'قهوة عربية' })).toHaveAttribute(
      'src',
      '/api/catalog/products/arabic-coffee/images/p3',
    );
    expect(thumbs.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('labels the thumbnails in English', async () => {
    serve(three);
    renderAt('/p/arabic-coffee', 'en');
    await screen.findByRole('img', { name: 'Arabic coffee' });
    expect(
      screen.getByRole('button', { name: 'Image 2 of 3' }),
    ).toBeInTheDocument();
  });

  it('has no thumbnails for one picture and a hidden placeholder for none', async () => {
    serve([{ id: 'p1', variantId: null }]);
    renderAt('/p/arabic-coffee');
    await screen.findByRole('img', { name: 'قهوة عربية' });
    expect(screen.queryByRole('button', { name: /^صورة/ })).toBeNull();
    expect(screen.getByTestId('gallery')).toHaveClass('bg-surface');
    cleanup();
    serve([]);
    renderAt('/p/arabic-coffee');
    await screen.findByRole('heading', { level: 1, name: 'قهوة عربية' });
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('gallery')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(screen.getByTestId('gallery')).toHaveClass('bg-muted');
  });
});

describe('card add to cart', () => {
  const CARDAMOM = {
    slug: 'cardamom',
    nameAr: 'هيل',
    nameEn: 'Cardamom',
    priceFils: 700,
    available: true,
    imageId: null,
    singleVariantId: 'v9',
  };
  const cartWith = (quantity: number) => ({
    lines: [
      {
        variantId: 'v9',
        productSlug: 'cardamom',
        nameAr: 'هيل',
        nameEn: 'Cardamom',
        attributes: {},
        quantity,
        unitPriceFils: 700,
        lineTotalFils: 700 * quantity,
        purchasable: true,
      },
    ],
    subtotalFils: 700 * quantity,
    currency: 'JOD' as const,
    itemCount: quantity,
  });
  const shop = (put: () => { status?: number; body: unknown }) =>
    mockApi((url, method) => {
      if (url.pathname === '/api/catalog/categories') {
        return { body: CATEGORIES };
      }
      if (url.pathname === '/api/catalog/products') {
        const base = page(3);
        return { body: { ...base, items: [...base.items, CARDAMOM] } };
      }
      if (url.pathname === '/api/cart' && method === 'GET') {
        return { body: cartWith(2) };
      }
      if (url.pathname === '/api/cart/items/v9' && method === 'PUT') {
        return put();
      }
      return undefined;
    });

  it('adds one more of a single-variant product from its card', async () => {
    const calls = shop(() => ({ body: cartWith(3) }));
    renderAt('/');
    await screen.findByRole('link', { name: 'السلة (2)' });
    const add = screen.getByRole('button', { name: 'أضف إلى السلة' });
    expect(add).toHaveAccessibleDescription('هيل');
    fireEvent.click(add);
    expect(await screen.findByText('أُضيفت إلى السلة.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'السلة (3)' })).toBeInTheDocument();
    expect(
      calls.requests
        .filter((r) => r.method === 'PUT')
        .map((r) => [r.path, r.body]),
    ).toEqual([['/api/cart/items/v9', { quantity: 3 }]]);
  });

  it('sends a product with several variants to its page and offers nothing when unavailable', async () => {
    shop(() => ({ body: cartWith(3) }));
    renderAt('/');
    const options = await screen.findByRole('link', { name: 'الخيارات' });
    expect(options).toHaveAttribute('href', '/p/arabic-coffee');
    expect(options).toHaveAccessibleDescription('قهوة عربية');
    expect(
      screen.getAllByRole('button', { name: 'أضف إلى السلة' }),
    ).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'الخيارات' })).toHaveLength(1);
  });

  it('shows the cart refusal next to the card', async () => {
    shop(() => ({ status: 409, body: { error: 'cart_full' } }));
    renderAt('/');
    await screen.findByRole('link', { name: 'السلة (2)' });
    fireEvent.click(screen.getByRole('button', { name: 'أضف إلى السلة' }));
    expect(
      await screen.findByText('وصلت السلة إلى الحد الأقصى من المنتجات.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'السلة (2)' })).toBeInTheDocument();
  });
});

describe('category tiles', () => {
  const SWEETS = {
    slug: 'sweets',
    parentSlug: null,
    nameAr: 'حلويات',
    nameEn: 'Sweets',
    coverSlug: 'dates-box',
    coverImageId: 'img-9',
  };
  const shop = () =>
    mockApi((url) => {
      if (url.pathname === '/api/catalog/categories') {
        return { body: [...CATEGORIES, SWEETS] };
      }
      if (url.pathname === '/api/catalog/products') {
        return { body: page(2) };
      }
      return undefined;
    });

  it('shows top categories on the first page with a picture or a letter', async () => {
    shop();
    renderAt('/');
    const tiles = await screen.findByRole('list', { name: 'الأصناف' });
    const links = await within(tiles).findAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['ممشروبات', 'حلويات']);
    expect(within(links[0]!).getByTestId('tile-letter')).toHaveTextContent('م');
    expect(within(links[0]!).queryByRole('img')).toBeNull();
    const picture = links[1]!.querySelector('img');
    expect(picture).toHaveAttribute('src', imageUrl('dates-box', 'img-9'));
    expect(picture).toHaveAttribute('alt', '');
    expect(within(links[1]!).queryByTestId('tile-letter')).toBeNull();
    fireEvent.click(links[0]!);
    await waitFor(() =>
      expect(window.location.search).toBe('?category=drinks'),
    );
    expect(screen.queryByTestId('category-tiles')).toBeNull();
  });

  it('labels the tiles in English and hides them when searching or paging', async () => {
    shop();
    const view = renderAt('/', 'en');
    const tiles = await screen.findByRole('list', { name: 'Categories' });
    expect(
      (await within(tiles).findAllByRole('link')).map((l) => l.textContent),
    ).toEqual(['DDrinks', 'Sweets']);
    view.unmount();
    for (const path of ['/?q=tea', '/?page=2']) {
      renderAt(path);
      await screen.findByRole('link', { name: /قهوة عربية/ });
      expect(screen.queryByTestId('category-tiles')).toBeNull();
      cleanup();
    }
  });
});
