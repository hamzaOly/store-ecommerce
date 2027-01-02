import {
  SORTS,
  type Cart,
  type CartLine,
  type Category,
  type ProductCard,
  type ProductDetail,
  type ProductPage,
  type Sort,
} from '../api';
import { isCurrency, type Currency } from '../i18n/money';

export type Snapshot = {
  categories: Category[];
  products: Record<Currency, ProductDetail[]>;
};

type Saved = { variantId: string; quantity: number };
type Answer = { status: number; body: unknown };

const PAGE_SIZE = 24;
const MAX_LINE = 10;
const CART_KEY = 'store.demoCart';
const NOT_FOUND: Answer = { status: 404, body: { error: 'not_found' } };

function ok(body: unknown): Answer {
  return { status: 200, body };
}

const LETTERS: Record<string, string> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ة: 'ه',
  ى: 'ي',
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱةى]/g, (c) => LETTERS[c] ?? c);
}

function lowest(product: ProductDetail): number {
  return Math.min(...product.variants.map((v) => v.priceFils));
}

function card(product: ProductDetail): ProductCard {
  const [only, ...rest] = product.variants;
  return {
    slug: product.slug,
    nameAr: product.nameAr,
    nameEn: product.nameEn,
    priceFils: lowest(product),
    available: product.variants.some((v) => v.available),
    imageId: product.images[0]?.id ?? null,
    singleVariantId: rest.length === 0 ? (only?.id ?? null) : null,
  };
}

function subtree(root: string, categories: Category[]): Set<string> {
  const found = new Set([root]);
  let before = 0;
  while (found.size > before) {
    before = found.size;
    for (const c of categories) {
      if (c.parentSlug !== null && found.has(c.parentSlug)) {
        found.add(c.slug);
      }
    }
  }
  return found;
}

function list(
  data: Snapshot,
  currency: Currency,
  params: URLSearchParams,
): ProductPage {
  const q = normalize(params.get('q')?.trim() ?? '');
  const category = params.get('category');
  const wanted = params.get('sort');
  const sort = SORTS.find((s) => s === wanted) ?? ('newest' satisfies Sort);
  const page = Number(params.get('page') ?? '1');
  const scope = category === null ? null : subtree(category, data.categories);
  const found = data.products[currency].filter(
    (p) =>
      (scope === null || scope.has(p.category.slug)) &&
      normalize(
        `${p.nameAr} ${p.nameEn} ${p.descriptionAr} ${p.descriptionEn}`,
      ).includes(q),
  );
  if (sort !== 'newest') {
    const way = sort === 'price_asc' ? 1 : -1;
    found.sort((a, b) => way * (lowest(a) - lowest(b)));
  }
  return {
    currency,
    items: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(card),
    page,
    pageSize: PAGE_SIZE,
    total: found.length,
  };
}

let memory: Saved[] = [];

function readCart(): Saved[] {
  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(CART_KEY) ?? '[]',
    );
    return Array.isArray(value)
      ? value.filter(
          (l: Partial<Saved> | null): l is Saved =>
            typeof l?.variantId === 'string' &&
            Number.isInteger(l.quantity) &&
            Number(l.quantity) >= 1 &&
            Number(l.quantity) <= MAX_LINE,
        )
      : [];
  } catch {
    return memory;
  }
}

function writeCart(lines: Saved[]): void {
  memory = lines;
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(lines));
  } catch {
    return;
  }
}

function find(data: Snapshot, currency: Currency, variantId: string) {
  for (const product of data.products[currency]) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (variant !== undefined) {
      return { product, variant };
    }
  }
  return null;
}

function cart(data: Snapshot, currency: Currency): Cart {
  const lines = readCart().flatMap((saved): CartLine[] => {
    const priced = find(data, currency, saved.variantId);
    const known =
      priced ??
      find(data, 'JOD', saved.variantId) ??
      find(data, 'USD', saved.variantId);
    if (known === null) {
      return [];
    }
    const unit = priced?.variant.available ? priced.variant.priceFils : null;
    return [
      {
        variantId: saved.variantId,
        productSlug: known.product.slug,
        nameAr: known.product.nameAr,
        nameEn: known.product.nameEn,
        attributes: known.variant.attributes,
        quantity: saved.quantity,
        unitPriceFils: unit,
        lineTotalFils: unit === null ? null : unit * saved.quantity,
        purchasable: unit !== null,
      },
    ];
  });
  return {
    lines,
    subtotalFils: lines.reduce((sum, l) => sum + (l.lineTotalFils ?? 0), 0),
    currency,
    itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
  };
}

function setLine(
  data: Snapshot,
  currency: Currency,
  variantId: string,
  quantity: number,
): Answer {
  const lines = readCart();
  if (quantity > 0) {
    if (find(data, currency, variantId)?.variant.available !== true) {
      return { status: 409, body: { error: 'unavailable' } };
    }
    const line = lines.find((l) => l.variantId === variantId);
    if (line === undefined) {
      lines.push({ variantId, quantity });
    } else {
      line.quantity = quantity;
    }
    writeCart(lines);
  } else {
    writeCart(lines.filter((l) => l.variantId !== variantId));
  }
  return ok(cart(data, currency));
}

export function answer(
  data: Snapshot,
  method: string,
  path: string,
  body: unknown,
): Answer {
  const url = new URL(path, 'http://demo.invalid');
  const asked = url.searchParams.get('currency');
  const currency = isCurrency(asked) ? asked : 'JOD';
  const parts = url.pathname.split('/').slice(1).map(decodeURIComponent);
  const [area, kind, id] = parts;
  if (area === 'catalog' && kind === 'categories') {
    return ok(data.categories);
  }
  if (area === 'catalog' && kind === 'products') {
    if (id === undefined) {
      return ok(list(data, currency, url.searchParams));
    }
    const product = data.products[currency].find((p) => p.slug === id);
    return product === undefined ? NOT_FOUND : ok(product);
  }
  if (area === 'cart' && kind === undefined) {
    return ok(cart(data, currency));
  }
  if (area === 'cart' && id !== undefined) {
    const quantity =
      method === 'DELETE' ? 0 : (body as { quantity: number }).quantity;
    return setLine(data, currency, id, quantity);
  }
  if (area === 'auth' && kind === 'session') {
    return { status: 401, body: { error: 'not_signed_in' } };
  }
  return NOT_FOUND;
}

export function startDemo(base: string): void {
  const real = window.fetch.bind(window);
  let loading: Promise<Snapshot> | null = null;
  const load = () => {
    loading ??= real(`${base}catalog.json`).then(
      async (res) => {
        if (!res.ok) {
          loading = null;
          throw new Error(`catalog status ${res.status}`);
        }
        return (await res.json()) as Snapshot;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };
  window.fetch = async (input, init) => {
    if (typeof input !== 'string' || !input.startsWith('/api/')) {
      return real(input, init);
    }
    const data = await load();
    init?.signal?.throwIfAborted();
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const reply = answer(data, init?.method ?? 'GET', input.slice(4), body);
    return Response.json(reply.body, { status: reply.status });
  };
}
