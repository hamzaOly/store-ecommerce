export type Category = {
  slug: string;
  parentSlug: string | null;
  nameAr: string;
  nameEn: string;
  coverSlug: string | null;
  coverImageId: string | null;
};

export type ProductCard = {
  slug: string;
  nameAr: string;
  nameEn: string;
  priceFils: number;
  available: boolean;
  imageId: string | null;
  singleVariantId: string | null;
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
  images: { id: string; variantId: string | null }[];
  variants: Variant[];
};

export function imageUrl(slug: string, id: string): string {
  return `/api/catalog/products/${encodeURIComponent(slug)}/images/${encodeURIComponent(id)}`;
}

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
    await res.text().catch(() => undefined);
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

export type CartLine = {
  variantId: string;
  productSlug: string;
  nameAr: string;
  nameEn: string;
  attributes: Record<string, unknown>;
  quantity: number;
  unitPriceFils: number | null;
  lineTotalFils: number | null;
  purchasable: boolean;
};

export type Cart = {
  lines: CartLine[];
  subtotalFils: number;
  itemCount: number;
};

export type Session = {
  audience: string;
  authStrength: string;
  phoneVerified: boolean;
};

export class ApiRefusal extends ApiError {
  constructor(
    status: number,
    readonly code: string,
    readonly reason: string | null = null,
  ) {
    super(status);
  }
}

async function send<T>(
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let code = 'error';
    let reason: string | null = null;
    try {
      const data = (await res.json()) as { error?: unknown; reason?: unknown };
      if (typeof data.error === 'string') {
        code = data.error;
      }
      if (typeof data.reason === 'string') {
        reason = data.reason;
      }
    } catch {
      code = 'error';
    }
    throw new ApiRefusal(res.status, code, reason);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const cartApi = {
  get: (signal?: AbortSignal) => getJson<Cart>('/cart', signal),
  set: (variantId: string, quantity: number) =>
    send<Cart>('PUT', `/cart/items/${encodeURIComponent(variantId)}`, {
      quantity,
    }),
  remove: (variantId: string) =>
    send<Cart>('DELETE', `/cart/items/${encodeURIComponent(variantId)}`, {}),
};

export const authApi = {
  session: async (): Promise<Session | null> => {
    try {
      return await getJson<Session>('/auth/session');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }
      throw error;
    }
  },
  requestCode: (phone: string, locale: string) =>
    send<{ status: string }>('POST', '/auth/otp/request', { phone, locale }),
  verifyCode: (phone: string, code: string, locale: string) =>
    send<{ signedIn: true }>('POST', '/auth/otp/verify', {
      phone,
      code,
      locale,
    }),
  requestPhone: (phone: string, locale: string) =>
    send<{ status: string }>('POST', '/auth/phone/request', { phone, locale }),
  verifyPhone: (phone: string, code: string) =>
    send<{ phoneVerified: true }>('POST', '/auth/phone/verify', {
      phone,
      code,
    }),
  signOut: () => send<unknown>('POST', '/auth/sign-out', {}),
};

export type OrderItem = {
  variantId: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  attributes: Record<string, unknown>;
  quantity: number;
  unitPriceFils: number;
  lineTotalFils: number;
};

export type Order = {
  reference: string;
  status: string;
  communicationStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: 'PICKUP' | 'DELIVERY';
  productsTotalFils: number;
  currency: string;
  items: OrderItem[];
  holds: 'ACTIVE' | 'RELEASED' | 'NONE';
  holdsUntil: string | null;
  createdAt: string;
};

export type MyOrder = { order: Order; financeWhatsappE164: string | null };

export type CheckoutRequest =
  | { checkoutKey: string; deliveryMethod: 'PICKUP'; consent: true }
  | {
      checkoutKey: string;
      deliveryMethod: 'DELIVERY';
      consent: true;
      feeNoticeVersion: string;
      address: Record<string, string>;
    };

export const orderApi = {
  checkout: (body: CheckoutRequest) =>
    send<{ order: Order }>('POST', '/checkout', body),
  get: (reference: string, signal?: AbortSignal) =>
    getJson<MyOrder>(`/orders/${encodeURIComponent(reference)}`, signal),
  linkOpened: (reference: string) =>
    send<undefined>(
      'POST',
      `/orders/${encodeURIComponent(reference)}/chat-link-opened`,
      {},
    ),
};
