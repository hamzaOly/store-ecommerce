export type Status = 'ACTIVE' | 'ARCHIVED';
export type Mode = 'WAREHOUSE' | 'DROPSHIPPING' | 'HYBRID';

export type Category = {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  status: Status;
};

export type Product = {
  id: string;
  categoryId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  status: Status;
  updatedAt: string;
};

export type Variant = {
  id: string;
  productId: string;
  sku: string;
  fulfillmentMode: Mode;
  attributes: Record<string, string | number>;
  status: Status;
  updatedAt: string;
};

export type PriceVersion = {
  id: string;
  amountFils: number;
  validFrom: string;
  current: boolean;
};

export type SessionInfo = { mfaFresh: boolean };
export type Outcome = { outcome: 'DELETED' | 'ARCHIVED' };

export type ProductFields = {
  categoryId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
};

export type OrderRow = {
  reference: string;
  status: string;
  paymentStatus: string;
  productsTotalFils: number;
  currency: string;
  deliveryMethod: string;
  createdAt: string;
};

export type OrderLine = {
  sku: string;
  nameEn: string;
  quantity: number;
  unitPriceFils: number;
  lineTotalFils: number;
};

export type OrderDetail = {
  reference: string;
  status: string;
  communicationStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  holds: string;
  holdsUntil: string | null;
  createdAt: string;
  items: OrderLine[];
};

export type QueueKind = 'finance' | 'sales';

export class StaffApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly reason: string | null,
  ) {
    super(`staff api ${status} ${code ?? ''}`);
  }
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const sends = method !== 'GET';
  const res = await fetch(`/api/staff${path}`, {
    method,
    headers: sends
      ? { Accept: 'application/json', 'Content-Type': 'application/json' }
      : { Accept: 'application/json' },
    credentials: 'same-origin',
    body: sends ? JSON.stringify(body ?? {}) : undefined,
    signal,
  });
  if (!res.ok) {
    let code: string | null = null;
    let reason: string | null = null;
    try {
      const data = (await res.json()) as { error?: string; reason?: string };
      code = data.error ?? null;
      reason = data.reason ?? null;
    } catch {
      code = null;
    }
    throw new StaffApiError(res.status, code, reason);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const staffApi = {
  session: (signal?: AbortSignal) =>
    call<SessionInfo>('GET', '/auth/session', undefined, signal),
  signIn: (login: string, password: string, code: string) =>
    call<{ signedIn: true }>('POST', '/auth/sign-in', {
      login,
      password,
      code,
    }),
  stepUp: (code: string) =>
    call<{ mfaFresh: true }>('POST', '/auth/step-up', { code }),
  signOut: () => call<void>('POST', '/auth/sign-out', {}),
  categories: (signal?: AbortSignal) =>
    call<{ items: Category[] }>(
      'GET',
      '/catalog/categories',
      undefined,
      signal,
    ),
  products: (
    query: { q: string; status: string; offset: number },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ limit: '20' });
    params.set('offset', String(query.offset));
    if (query.q !== '') {
      params.set('q', query.q);
    }
    if (query.status !== '') {
      params.set('status', query.status);
    }
    return call<{ items: Product[]; total: number }>(
      'GET',
      `/catalog/products?${params.toString()}`,
      undefined,
      signal,
    );
  },
  product: (id: string, signal?: AbortSignal) =>
    call<Product & { variants: Variant[] }>(
      'GET',
      `/catalog/products/${encodeURIComponent(id)}`,
      undefined,
      signal,
    ),
  createProduct: (fields: ProductFields) =>
    call<Product>('POST', '/catalog/products', fields),
  patchProduct: (
    id: string,
    expectedUpdatedAt: string,
    fields: Partial<ProductFields>,
  ) =>
    call<Product>('PATCH', `/catalog/products/${encodeURIComponent(id)}`, {
      expectedUpdatedAt,
      ...fields,
    }),
  productStatus: (id: string, action: 'archive' | 'restore') =>
    call<Product>(
      'POST',
      `/catalog/products/${encodeURIComponent(id)}/${action}`,
      {},
    ),
  eraseProduct: (id: string) =>
    call<Outcome>('DELETE', `/catalog/products/${encodeURIComponent(id)}`),
  createVariant: (
    productId: string,
    sku: string,
    fulfillmentMode: Mode,
    attributes: Record<string, string | number>,
  ) =>
    call<Variant>(
      'POST',
      `/catalog/products/${encodeURIComponent(productId)}/variants`,
      { sku, fulfillmentMode, attributes },
    ),
  patchVariant: (
    id: string,
    expectedUpdatedAt: string,
    attributes: Record<string, string | number>,
  ) =>
    call<Variant>('PATCH', `/catalog/variants/${encodeURIComponent(id)}`, {
      expectedUpdatedAt,
      attributes,
    }),
  variantStatus: (id: string, action: 'archive' | 'restore') =>
    call<Variant>(
      'POST',
      `/catalog/variants/${encodeURIComponent(id)}/${action}`,
      {},
    ),
  eraseVariant: (id: string) =>
    call<Outcome>('DELETE', `/catalog/variants/${encodeURIComponent(id)}`),
  orders: (
    kind: QueueKind,
    offset: number,
    signal?: AbortSignal,
  ): Promise<{ items: OrderRow[]; total: number }> =>
    call<{
      items: (Omit<OrderRow, 'createdAt'> & {
        createdAt?: string;
        handedAt?: string;
      })[];
      total: number;
    }>(
      'GET',
      `/${kind}/orders?limit=20&offset=${String(offset)}`,
      undefined,
      signal,
    ).then((page) => ({
      total: page.total,
      items: page.items.map(({ handedAt, ...row }) => ({
        ...row,
        createdAt: row.createdAt ?? handedAt ?? '',
      })),
    })),
  order: (kind: QueueKind, reference: string, signal?: AbortSignal) =>
    call<{ order: OrderDetail }>(
      'GET',
      `/${kind}/orders/${encodeURIComponent(reference)}`,
      undefined,
      signal,
    ).then((detail) => detail.order),
  prices: (variantId: string, signal?: AbortSignal) =>
    call<{ items: PriceVersion[] }>(
      'GET',
      `/variants/${encodeURIComponent(variantId)}/prices`,
      undefined,
      signal,
    ),
  setPrice: (variantId: string, amountFils: number) =>
    call<unknown>('POST', `/variants/${encodeURIComponent(variantId)}/prices`, {
      amountFils,
    }),
};
