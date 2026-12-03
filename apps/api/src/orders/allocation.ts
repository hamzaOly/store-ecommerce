import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export type AllocationReason =
  | 'order_not_found'
  | 'order_not_open'
  | 'already_allocated'
  | 'variant_unavailable'
  | 'insufficient_stock';

export class AllocationError extends Error {
  constructor(
    readonly reason: AllocationReason,
    readonly itemId: string | null = null,
  ) {
    super(reason);
  }
}

export type Placed = {
  itemId: string;
  allocationId: string;
  source: 'WAREHOUSE' | 'SUPPLIER';
  quantity: number;
  reservationId: string | null;
};

type Item = { id: string; variantId: string; quantity: number };
type Variant = { id: string; mode: string; status: string };
type Stock = {
  id: string;
  variantId: string;
  warehouseId: string;
  free: number;
};
type Offer = {
  id: string;
  variantId: string;
  supplierId: string;
  min: number;
  max: number | null;
};
type Step =
  | { kind: 'WAREHOUSE'; item: Item; stock: Stock; quantity: number }
  | { kind: 'SUPPLIER'; item: Item; offer: Offer; quantity: number };

const holds = (mode: string) => mode === 'WAREHOUSE' || mode === 'HYBRID';

async function load(tx: Tx, orderId: string) {
  const order = await tx.$queryRaw<{ policy: string; status: string }[]>`
    SELECT policy_id AS policy, status::text AS status
      FROM app.orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  if (order.length === 0) {
    throw new AllocationError('order_not_found');
  }
  if (order[0].status !== 'OPEN') {
    throw new AllocationError('order_not_open');
  }
  const items = await tx.$queryRaw<Item[]>`
    SELECT i.id, i.variant_id AS "variantId", i.quantity
      FROM app.order_items i
     WHERE i.version_id = (
       SELECT id FROM app.order_versions
        WHERE order_id = ${orderId}::uuid ORDER BY version_number DESC LIMIT 1)
     ORDER BY i.id`;
  const taken = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM app.fulfillment_allocations
     WHERE order_id = ${orderId}::uuid AND state = 'ACTIVE'`;
  if (Number(taken[0].n) > 0) {
    throw new AllocationError('already_allocated');
  }
  return { policy: order[0].policy, items };
}

async function lockVariants(
  tx: Tx,
  items: Item[],
): Promise<Map<string, Variant>> {
  const ids = items.map((i) => i.variantId);
  const rows = await tx.$queryRaw<Variant[]>`
    SELECT id, fulfillment_mode::text AS mode, status::text AS status
      FROM app.product_variants WHERE id = ANY(${ids}::uuid[])
     ORDER BY id FOR SHARE`;
  return new Map(rows.map((r) => [r.id, r]));
}

function lockStock(tx: Tx, ids: string[]): Promise<Stock[]> {
  return tx.$queryRaw<Stock[]>`
    SELECT id, variant_id AS "variantId", warehouse_id AS "warehouseId", free
      FROM app.lock_stock_for_allocation(${ids}::uuid[])`;
}

function eligibleOffers(tx: Tx, ids: string[]): Promise<Offer[]> {
  return tx.$queryRaw<Offer[]>`
    SELECT o.id, o.variant_id AS "variantId", o.supplier_id AS "supplierId",
           o.min_quantity AS min, o.max_quantity AS max
      FROM app.supplier_offers o
      JOIN LATERAL app.offer_eligibility(o.id) e ON e.eligible
      JOIN LATERAL (
        SELECT cost_fils FROM app.supplier_offer_costs
         WHERE offer_id = o.id AND valid_from <= clock_timestamp()
         ORDER BY valid_from DESC LIMIT 1) c ON true
     WHERE o.variant_id = ANY(${ids}::uuid[])
     ORDER BY c.cost_fils, o.id`;
}

function plan(
  items: Item[],
  variants: Map<string, Variant>,
  stock: Stock[],
  offers: Offer[],
): Step[] {
  const steps: Step[] = [];
  for (const item of items) {
    const variant = variants.get(item.variantId);
    if (variant === undefined || variant.status !== 'ACTIVE') {
      throw new AllocationError('variant_unavailable', item.id);
    }
    let left = item.quantity;
    if (holds(variant.mode)) {
      const rows = stock
        .filter((s) => s.variantId === item.variantId && s.free > 0)
        .sort((a, b) => b.free - a.free || a.id.localeCompare(b.id));
      for (const row of rows) {
        if (left === 0) {
          break;
        }
        const take = Math.min(row.free, left);
        steps.push({ kind: 'WAREHOUSE', item, stock: row, quantity: take });
        left -= take;
      }
    }
    if (left > 0) {
      const offer = offers.find(
        (o) =>
          o.variantId === item.variantId &&
          o.min <= left &&
          (o.max === null || left <= o.max),
      );
      if (offer !== undefined) {
        steps.push({ kind: 'SUPPLIER', item, offer, quantity: left });
        left = 0;
      }
    }
    if (left > 0) {
      throw new AllocationError('insufficient_stock', item.id);
    }
  }
  return steps;
}

export async function allocateOrder(
  tx: Tx,
  orderId: string,
): Promise<Placed[]> {
  const { policy, items } = await load(tx, orderId);
  const variants = await lockVariants(tx, items);
  const ids = items.map((i) => i.variantId);
  const stock = await lockStock(tx, ids);
  const offers = await eligibleOffers(tx, ids);
  const steps = plan(items, variants, stock, offers);

  const groups = new Map<string, string>();
  const placed: Placed[] = [];
  const ordered = [...steps].sort((a, b) =>
    sortKey(a).localeCompare(sortKey(b)),
  );
  for (const step of ordered) {
    const name = groupName(step);
    let group = groups.get(name);
    if (group === undefined) {
      const rows =
        step.kind === 'WAREHOUSE'
          ? await tx.$queryRaw<{ id: string }[]>`
              INSERT INTO app.order_fulfillment_groups (order_id, source_type, warehouse_id, updated_at)
              VALUES (${orderId}::uuid, 'WAREHOUSE', ${step.stock.warehouseId}::uuid, now())
              RETURNING id`
          : await tx.$queryRaw<{ id: string }[]>`
              INSERT INTO app.order_fulfillment_groups (order_id, source_type, supplier_id, updated_at)
              VALUES (${orderId}::uuid, 'SUPPLIER', ${step.offer.supplierId}::uuid, now())
              RETURNING id`;
      group = rows[0].id;
      groups.set(name, group);
    }
    if (step.kind === 'WAREHOUSE') {
      const alloc = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app.fulfillment_allocations (group_id, order_id, order_item_id, variant_id, source_type, inventory_id, quantity, updated_at)
        VALUES (${group}::uuid, ${orderId}::uuid, ${step.item.id}::uuid, ${step.item.variantId}::uuid, 'WAREHOUSE', ${step.stock.id}::uuid, ${step.quantity}, now())
        RETURNING id`;
      const hold = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app.stock_reservations (allocation_id, inventory_id, policy_id, quantity, expires_at, updated_at)
        VALUES (${alloc[0].id}::uuid, ${step.stock.id}::uuid, ${policy}::uuid, ${step.quantity}, now(), now())
        RETURNING id`;
      placed.push({
        itemId: step.item.id,
        allocationId: alloc[0].id,
        source: 'WAREHOUSE',
        quantity: step.quantity,
        reservationId: hold[0].id,
      });
    } else {
      const alloc = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app.fulfillment_allocations (group_id, order_id, order_item_id, variant_id, source_type, offer_id, quantity, updated_at)
        VALUES (${group}::uuid, ${orderId}::uuid, ${step.item.id}::uuid, ${step.item.variantId}::uuid, 'SUPPLIER', ${step.offer.id}::uuid, ${step.quantity}, now())
        RETURNING id`;
      placed.push({
        itemId: step.item.id,
        allocationId: alloc[0].id,
        source: 'SUPPLIER',
        quantity: step.quantity,
        reservationId: null,
      });
    }
  }
  return placed;
}

function groupName(step: Step): string {
  return step.kind === 'WAREHOUSE'
    ? `W:${step.stock.warehouseId}`
    : `S:${step.offer.supplierId}`;
}

function sortKey(step: Step): string {
  return step.kind === 'WAREHOUSE'
    ? `${groupName(step)}:${step.item.id}:${step.stock.id}`
    : `${groupName(step)}:${step.item.id}:${step.offer.id}`;
}
