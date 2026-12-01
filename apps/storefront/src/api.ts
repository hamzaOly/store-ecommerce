export type Category = {
  slug: string;
  parentSlug: string | null;
  nameAr: string;
  nameEn: string;
};

export type ProductCard = {
  slug: string;
  nameAr: string;
  nameEn: string;
  priceFils: number;
  available: boolean;
};

export type ProductPage = {
  items: ProductCard[];
  page: number;
  pageSize: number;
  total: number;
};

export type Variant = {
  id: string;
  attributes: Record<string, unknown>;
  priceFils: number;
  available: boolean;
};

export type ProductDetail = {
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: { slug: string; nameAr: string; nameEn: string };
  variants: Variant[];
};

export const SORTS = ['newest', 'price_asc', 'price_desc'] as const;
export type Sort = (typeof SORTS)[number];

export type ListQuery = {
  q?: string;
  category?: string;
  sort: Sort;
  page: number;
};

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`api status ${status}`);
  }
}

const BASE = '/api';

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) {
    throw new ApiError(res.status);
  }
  return (await res.json()) as T;
}

export function listSearch(query: ListQuery): string {
  const params = new URLSearchParams();
  if (query.q !== undefined) {
    params.set('q', query.q);
  }
  if (query.category !== undefined) {
    params.set('category', query.category);
  }
  params.set('sort', query.sort);
  params.set('page', String(query.page));
  return params.toString();
}

export const api = {
  categories: (signal?: AbortSignal) =>
    getJson<Category[]>('/catalog/categories', signal),
  products: (query: ListQuery, signal?: AbortSignal) =>
    getJson<ProductPage>(`/catalog/products?${listSearch(query)}`, signal),
  product: (slug: string, signal?: AbortSignal) =>
    getJson<ProductDetail>(
      `/catalog/products/${encodeURIComponent(slug)}`,
      signal,
    ),
};
