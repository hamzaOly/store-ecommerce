import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export type OrderView = {
  reference: string;
  status: string;
  communicationStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  destinationCountry: string | null;
  items: {
    variantId: string;
    sku: string;
    nameAr: string;
    nameEn: string;
    attributes: Record<string, unknown>;
    quantity: number;
    unitPriceFils: number;
    lineTotalFils: number;
  }[];
  holds: 'ACTIVE' | 'RELEASED' | 'NONE';
  holdsUntil: string | null;
  createdAt: string;
};

function safe(value: bigint | number): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError('amount out of range');
  }
  return n;
}

export async function loadOrderView(
  tx: Tx,
  orderId: string,
): Promise<OrderView> {
  const head = await tx.$queryRaw<
    {
      reference: string;
      status: string;
      communication: string;
      payment: string;
      fulfillment: string;
      method: string;
      total: bigint;
      currency: string;
      country: string | null;
      versionId: string;
      createdAt: Date;
    }[]
  >`
    SELECT o.reference, o.status::text AS status, o.communication_status::text AS communication,
           o.payment_status::text AS payment, o.fulfillment_status::text AS fulfillment,
           v.delivery_method::text AS method, v.products_total_fils AS total, v.currency,
           v.destination_country AS country,
           v.id AS "versionId", o.created_at AS "createdAt"
      FROM app.orders o
      JOIN app.order_versions v ON v.order_id = o.id
     WHERE o.id = ${orderId}::uuid
     ORDER BY v.version_number DESC LIMIT 1`;
  const items = await tx.$queryRaw<
    {
      variantId: string;
      sku: string;
      nameAr: string;
      nameEn: string;
      attributes: Record<string, unknown>;
      quantity: number;
      unit: bigint;
      line: bigint;
    }[]
  >`
    SELECT i.variant_id AS "variantId", i.sku, i.name_ar AS "nameAr", i.name_en AS "nameEn",
           v.attributes, i.quantity, i.unit_price_fils AS unit, i.line_total_fils AS line
      FROM app.order_items i JOIN app.product_variants v ON v.id = i.variant_id
     WHERE i.version_id = ${head[0].versionId}::uuid ORDER BY i.id`;
  const holds = await holdState(tx, orderId);
  const h = head[0];
  return {
    reference: h.reference,
    status: h.status,
    communicationStatus: h.communication,
    paymentStatus: h.payment,
    fulfillmentStatus: h.fulfillment,
    deliveryMethod: h.method,
    productsTotalFils: safe(h.total),
    currency: h.currency,
    destinationCountry: h.country,
    items: items.map((i) => ({
      variantId: i.variantId,
      sku: i.sku,
      nameAr: i.nameAr,
      nameEn: i.nameEn,
      attributes: i.attributes,
      quantity: i.quantity,
      unitPriceFils: safe(i.unit),
      lineTotalFils: safe(i.line),
    })),
    holds: holds.holds,
    holdsUntil: holds.until,
    createdAt: h.createdAt.toISOString(),
  };
}

export async function holdState(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<{
  holds: 'ACTIVE' | 'RELEASED' | 'NONE';
  until: string | null;
}> {
  const rows = await tx.$queryRaw<
    { until: Date | null; active: bigint; released: bigint }[]
  >`
    SELECT min(r.expires_at) FILTER (WHERE r.status IN ('ACTIVE', 'EXTENDED')) AS until,
           count(*) FILTER (WHERE r.status IN ('ACTIVE', 'EXTENDED')) AS active,
           count(*) FILTER (WHERE r.status = 'RELEASED') AS released
      FROM app.stock_reservations r
      JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
     WHERE a.order_id = ${orderId}::uuid`;
  return {
    holds:
      Number(rows[0].active) > 0
        ? 'ACTIVE'
        : Number(rows[0].released) > 0
          ? 'RELEASED'
          : 'NONE',
    until: rows[0].until?.toISOString() ?? null,
  };
}
