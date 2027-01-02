import type { Currency } from '../i18n/money';

export type Status = 'ACTIVE' | 'ARCHIVED';
export type ProductStatus = Status | 'DRAFT';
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
  status: ProductStatus;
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

export type ImageRow = {
  id: string;
  variantId: string | null;
  position: number;
  scanStatus: 'PENDING' | 'CLEAN' | 'REJECTED';
};

export type StockLocation = { id: string; code: string; status: string };

export type Balance = {
  locationId: string;
  locationCode: string;
  onHand: number;
  reserved: number;
  available: number;
};

export type Movement = {
  variantId: string;
  locationId: string;
  reason: 'INITIAL' | 'ADJUSTMENT';
  delta: number;
  operationKey: string;
};

export type PriceVersion = {
  id: string;
  amountFils: number;
  currency: Currency;
  validFrom: string;
  current: boolean;
};

export type SessionInfo = {
  mfaFresh: boolean;
  roleFamilies?: string[];
  permissions?: string[];
};
export type Outcome = { outcome: 'DELETED' | 'ARCHIVED' };

export type ProductFields = {
  categoryId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
};

export type QuickInput = {
  requestKey: string;
  categoryId: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  amountFils: number;
  amountUsdCents?: number;
  quantity: number;
};

export type QuickMade = {
  id: string;
  variantId: string;
  slug: string;
  sku: string;
};

export type Deadline = { kind: 'HOLD' | 'SETTLEMENT'; at: string } | null;

export type FinanceWallet = { code: string; nameAr: string; nameEn: string };

export type PaymentInput = {
  walletCode: string;
  transactionReference: string;
  amountFils: number;
  creditedAt: string;
  evidence: { data: string };
};

export type OrderRow = {
  deadline?: Deadline;
  reference: string;
  status: string;
  paymentStatus: string;
  productsTotalFils: number;
  currency: Currency;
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
  destinationCountry: string | null;
  productsTotalFils: number;
  currency: Currency;
  holds: string;
  holdsUntil: string | null;
  createdAt: string;
  items: OrderLine[];
  deadline?: Deadline;
};

export type QueueKind = 'finance' | 'sales';

export type FulfilmentStep = 'prepared' | 'out' | 'delivered';

export type RefundReason =
  | 'OVERPAYMENT'
  | 'LATE_PAYMENT'
  | 'CANCELLED_ORDER'
  | 'SUPPLIER_SHORTAGE'
  | 'FAILED_DELIVERY'
  | 'PAYMENT_ERROR'
  | 'LEGAL_REMEDY';

export type RefundStatus =
  | 'REQUESTED'
  | 'APPROVED_FINANCE'
  | 'OWNER_APPROVAL_REQUIRED'
  | 'APPROVED_OWNER'
  | 'TRANSFER_SENT'
  | 'VERIFIED_COMPLETE'
  | 'UNKNOWN'
  | 'FAILED';

export type AuditItem = {
  id: string;
  occurredAt: string;
  actorKind: string;
  actorId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  result: string;
  correlationId: string;
  details: Record<string, unknown>;
};

export type SecurityItem = {
  id: string;
  occurredAt: string;
  eventType: string;
  severity: string;
  subjectUserId: string | null;
  networkRecorded: boolean;
  correlationId: string;
  details: Record<string, unknown>;
};

export type Paged<T> = {
  items: T[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

export type Filter = Record<string, string>;

export const AUDIT_PAGE = 25;

function queryOf(filter: Filter, offset: number): string {
  const params = new URLSearchParams({
    limit: String(AUDIT_PAGE),
    offset: String(offset),
  });
  for (const [key, value] of Object.entries(filter)) {
    if (value !== '') {
      params.set(key, value);
    }
  }
  return params.toString();
}

export type LateReturn = {
  verificationId: string;
  orderReference: string;
  amountFils: number;
  currency: Currency;
  walletCode: string;
  transactionReference: string;
  creditedAt: string;
  recordedAt: string;
  returnRequested: boolean;
};

export type Refund = {
  id: string;
  orderReference: string;
  requestKey: string;
  amountFils: number;
  currency: Currency;
  reason: RefundReason;
  status: RefundStatus;
  ownerApprovalRequired: boolean;
  requestedAt: string;
  approvals: { kind: string; approvedAt: string }[];
  executions: {
    id: string;
    outcome: string;
    walletCode: string | null;
    outboundReference: string | null;
    hasProof: boolean;
    executedAt: string;
  }[];
};

export type ExecutionOutcome =
  'TRANSFER_SENT' | 'VERIFIED_COMPLETE' | 'UNKNOWN' | 'FAILED';

export type ExecutionBody = {
  outcome: ExecutionOutcome;
  walletCode?: string;
  outboundReference?: string;
  proof?: { data: string };
};

export type ReportRange = {
  from: string;
  to: string;
  unit: 'day' | 'month';
  currency: Currency;
};

export type Contact = {
  phone?: string;
  address?: string;
  location?: string;
};

export type RevenueRow = {
  period: string;
  receiptsFils: number;
  refundsFils: number;
  expensesFils: number;
  supplierCostFils: number;
  profitFils: number;
};

export type RevenueReport = {
  rows: RevenueRow[];
  totals: Omit<RevenueRow, 'period'>;
  notes: string[];
};

export type SupplierLine = {
  supplierId: string;
  supplierName: string;
  purchaseOrders: number;
  orderedQuantity: number;
  confirmedQuantity: number;
  confirmedCostFils: number;
  receivedQuantity: number;
  unreceivedQuantity: number;
  failedQuantity: number;
};

export type OpenRefund = {
  id: string;
  orderReference: string;
  amountFils: number;
  currency: Currency;
  reason: string;
  status: string;
  ageHours: number;
};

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
  quickProduct: (input: QuickInput) =>
    call<QuickMade>('POST', '/catalog/quick-products', input),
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
  productStatus: (id: string, action: 'archive' | 'restore' | 'publish') =>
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
  setMode: (id: string, expectedUpdatedAt: string, fulfillmentMode: Mode) =>
    call<Variant>('PATCH', `/catalog/variants/${encodeURIComponent(id)}`, {
      expectedUpdatedAt,
      fulfillmentMode,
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
    call<{ order: OrderDetail; deadline?: Deadline }>(
      'GET',
      `/${kind}/orders/${encodeURIComponent(reference)}`,
      undefined,
      signal,
    ).then((detail) => ({
      ...detail.order,
      deadline: detail.deadline ?? null,
    })),
  contact: (reference: string) =>
    call<Contact>('GET', `/orders/${encodeURIComponent(reference)}/contact`),
  financeWallets: (signal?: AbortSignal) =>
    call<{ items: (FinanceWallet & { active: boolean })[] }>(
      'GET',
      '/finance/wallet-methods',
      undefined,
      signal,
    ),
  messageReceipt: (reference: string, senderPhone: string) =>
    call<{ matched: boolean }>(
      'POST',
      `/finance/orders/${encodeURIComponent(reference)}/message-receipt`,
      { senderPhone },
    ),
  verifyPayment: (reference: string, input: PaymentInput) =>
    call<{ replayed: boolean; payment: { paymentStatus: string } }>(
      'POST',
      `/finance/orders/${encodeURIComponent(reference)}/verifications`,
      input,
    ),
  cancelOrder: (reference: string, reason: 'NOT_PAID' | 'UNDERPAID_WINDOW') =>
    call<{ status: string }>(
      'POST',
      `/finance/orders/${encodeURIComponent(reference)}/cancel`,
      { reason },
    ),
  salesMessage: (reference: string) =>
    call<{ toE164: string | null; text: string }>(
      'GET',
      `/finance/orders/${encodeURIComponent(reference)}/sales-message`,
    ),
  salesLinkOpened: (reference: string) =>
    call<void>(
      'POST',
      `/finance/orders/${encodeURIComponent(reference)}/sales-link-opened`,
      {},
    ),
  fulfil: (reference: string, step: FulfilmentStep) =>
    call<{ fulfillmentStatus: string }>(
      'POST',
      `/sales/orders/${encodeURIComponent(reference)}/${step}`,
      {},
    ),
  images: (productId: string, signal?: AbortSignal) =>
    call<{ items: ImageRow[] }>(
      'GET',
      `/catalog/products/${encodeURIComponent(productId)}/images`,
      undefined,
      signal,
    ),
  uploadImage: (productId: string, data: string, variantId: string | null) =>
    call<ImageRow>(
      'POST',
      `/catalog/products/${encodeURIComponent(productId)}/images`,
      { data, variantId },
    ),
  locations: async (signal?: AbortSignal): Promise<StockLocation[]> => {
    const res = await call<{
      items: { status: string; locations: StockLocation[] }[];
    }>('GET', '/warehouses', undefined, signal);
    return res.items
      .filter((w) => w.status === 'ACTIVE')
      .flatMap((w) => w.locations)
      .filter((l) => l.status === 'ACTIVE');
  },
  balances: (variantId: string, signal?: AbortSignal) =>
    call<{ items: Balance[] }>(
      'GET',
      `/inventory?variantId=${encodeURIComponent(variantId)}`,
      undefined,
      signal,
    ),
  moveStock: (movement: Movement) =>
    call<unknown>('POST', '/inventory/movements', movement),
  prices: (variantId: string, signal?: AbortSignal) =>
    call<{ items: PriceVersion[] }>(
      'GET',
      `/variants/${encodeURIComponent(variantId)}/prices`,
      undefined,
      signal,
    ),
  setPrice: (variantId: string, amountFils: number, currency: Currency) =>
    call<unknown>('POST', `/variants/${encodeURIComponent(variantId)}/prices`, {
      amountFils,
      currency,
    }),
  refunds: (status: string, offset: number, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: '20' });
    params.set('offset', String(offset));
    if (status !== '') {
      params.set('status', status);
    }
    return call<{ items: Refund[]; total: number }>(
      'GET',
      `/refunds?${params.toString()}`,
      undefined,
      signal,
    );
  },
  lateReturns: (signal?: AbortSignal) =>
    call<{ items: LateReturn[] }>('GET', '/late-payments', undefined, signal),
  requestRefund: (
    reference: string,
    body: {
      requestKey: string;
      reason: RefundReason;
      currency: Currency;
      amountFils?: number;
    },
  ) =>
    call<{ refund: { id: string; status: string }; replayed: boolean }>(
      'POST',
      `/orders/${encodeURIComponent(reference)}/refunds`,
      body,
    ),
  approveRefund: (id: string, kind: 'finance' | 'owner') =>
    call<Refund>(
      'POST',
      `/refunds/${encodeURIComponent(id)}/${kind}-approval`,
      {},
    ),
  executeRefund: (id: string, body: ExecutionBody) =>
    call<Refund>('POST', `/refunds/${encodeURIComponent(id)}/executions`, body),
  revenue: (range: ReportRange, signal?: AbortSignal) =>
    call<RevenueReport>(
      'GET',
      `/reports/revenue?${new URLSearchParams(range).toString()}`,
      undefined,
      signal,
    ),
  supplierReport: (signal?: AbortSignal) =>
    call<{ items: SupplierLine[] }>(
      'GET',
      '/reports/suppliers',
      undefined,
      signal,
    ),
  openRefunds: (signal?: AbortSignal) =>
    call<{ items: OpenRefund[]; byStatus: Record<string, number> }>(
      'GET',
      '/reports/open-refunds',
      undefined,
      signal,
    ),
  permissions: (signal?: AbortSignal) =>
    call<{ permissions: string[] }>(
      'GET',
      '/me/permissions',
      undefined,
      signal,
    ),
  auditLogs: (filter: Filter, offset: number, signal?: AbortSignal) =>
    call<Paged<AuditItem>>(
      'GET',
      `/audit-logs?${queryOf(filter, offset)}`,
      undefined,
      signal,
    ),
  securityEvents: (filter: Filter, offset: number, signal?: AbortSignal) =>
    call<Paged<SecurityItem>>(
      'GET',
      `/security-events?${queryOf(filter, offset)}`,
      undefined,
      signal,
    ),
  auditCsvUrl: (filter: Filter) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) {
      if (value !== '') {
        params.set(key, value);
      }
    }
    return `/api/staff/audit-logs.csv?${params.toString()}`;
  },
  postingsUrl: (from: string, to: string) =>
    `/api/staff/reports/postings.csv?${new URLSearchParams({ from, to }).toString()}`,
};
