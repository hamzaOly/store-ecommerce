import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound, type Rule } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../money/currency.js';
import { AllocationError, allocateOrder } from '../orders/allocation.js';
import { priceLines } from '../orders/order-lines.js';
import { loadOrderView, type OrderView } from '../orders/order-view.js';
import type {
  CheckInput,
  ConfirmationInput,
  FailureInput,
  ListQuery,
  PurchaseOrderInput,
  ReplacementInput,
} from './procurement.input.js';

type Tx = Prisma.TransactionClient;

const RULES: Rule[] = [
  ['purchase order needs an open paid order', 'not_paid'],
  ['offer has no valid cost', 'no_cost'],
  ['purchase order item exceeds allocation', 'exceeds_allocation'],
  ['accepted quantity exceeds requested quantity', 'exceeds_requested'],
  ['affected quantity exceeds requested quantity', 'exceeds_requested'],
  ['purchase order is not awaiting confirmation', 'not_awaiting'],
  ['order is not open', 'order_closed'],
  ['supplier_confirmations_purchase_order_item_id_key', 'already_confirmed'],
];

export type SupplierOrderItem = {
  reference: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  productsTotalFils: number;
  currency: string;
  supplierLines: number;
  purchaseOrders: number;
  createdAt: string;
};

export type SupplierLine = {
  allocationId: string;
  quantity: number;
  supplier: { id: string; code: string; nameEn: string };
  offerId: string;
  externalSku: string;
  sku: string;
  latestCheck: {
    result: string;
    availableQuantity: number | null;
    checkedAt: string;
  } | null;
};

export type PurchaseOrderView = {
  id: string;
  supplierId: string;
  merchantReference: string;
  status: string;
  items: {
    id: string;
    allocationId: string;
    quantity: number;
    unitCostFils: number;
    confirmation: {
      acceptedQuantity: number;
      confirmedUnitCostFils: number;
      priceDifferenceFils: number;
      evidenceReference: string;
      confirmedAt: string;
    } | null;
    failures: {
      reason: string;
      affectedQuantity: number;
      evidenceReference: string;
      recordedAt: string;
    }[];
  }[];
};

export type SupplierOrderDetail = {
  id: string;
  order: OrderView;
  lines: SupplierLine[];
  purchaseOrders: PurchaseOrderView[];
};

@Injectable()
export class ProcurementService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    actor: string,
    query: ListQuery,
  ): Promise<{ items: SupplierOrderItem[]; total: number }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          reference: string;
          payment: string;
          fulfillment: string;
          total: bigint;
          currency: string;
          lines: bigint;
          pos: bigint;
          createdAt: Date;
          count: bigint;
        }[]
      >`
        SELECT o.reference, o.payment_status::text AS payment, o.fulfillment_status::text AS fulfillment,
               v.products_total_fils AS total, v.currency,
               (SELECT count(*) FROM app.fulfillment_allocations a
                 WHERE a.order_id = o.id AND a.source_type = 'SUPPLIER' AND a.state = 'ACTIVE') AS lines,
               (SELECT count(*) FROM app.supplier_purchase_orders p WHERE p.order_id = o.id) AS pos,
               o.created_at AS "createdAt", count(*) OVER () AS count
          FROM app.orders o
          JOIN LATERAL (
            SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
          ) v ON true
         WHERE o.status = 'OPEN' AND EXISTS (
           SELECT 1 FROM app.fulfillment_allocations a
            WHERE a.order_id = o.id AND a.source_type = 'SUPPLIER' AND a.state = 'ACTIVE')
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ${query.limit} OFFSET ${query.offset}`;
      return {
        items: rows.map((r) => ({
          reference: r.reference,
          paymentStatus: r.payment,
          fulfillmentStatus: r.fulfillment,
          productsTotalFils: Number(r.total),
          currency: r.currency,
          supplierLines: Number(r.lines),
          purchaseOrders: Number(r.pos),
          createdAt: r.createdAt.toISOString(),
        })),
        total: rows.length === 0 ? 0 : Number(rows[0].count),
      };
    });
  }

  get(actor: string, reference: string): Promise<SupplierOrderDetail> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const id = await this.supplierOrder(tx, reference);
      return this.detail(tx, id);
    });
  }

  async check(actor: string, reference: string, input: CheckInput) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const id = await this.supplierOrder(tx, reference);
        const alloc = await this.allocation(tx, id, input.allocationId);
        const rows = await tx.$queryRaw<{ id: string; checkedAt: Date }[]>`
          INSERT INTO app.supplier_availability_checks (order_id, offer_id, requested_quantity, result, available_quantity, checked_by)
          VALUES (${id}::uuid, ${alloc.offerId}::uuid, ${alloc.quantity}, ${input.result}::app.availability_result, ${input.availableQuantity}, ${actor}::uuid)
          RETURNING id, checked_at AS "checkedAt"`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: id,
          action: 'supplier_check',
          details: { result: input.result },
        });
        return {
          result: input.result,
          availableQuantity: input.availableQuantity,
          requestedQuantity: alloc.quantity,
          checkedAt: rows[0].checkedAt.toISOString(),
        };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async createPurchaseOrder(
    actor: string,
    reference: string,
    input: PurchaseOrderInput,
  ): Promise<{ purchaseOrder: PurchaseOrderView; replayed: boolean }> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const id = await this.supplierOrder(tx, reference);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('supplier_po:' || ${id}, 0))`;
        const found = await tx.$queryRaw<
          {
            id: string;
            offerId: string;
            groupId: string;
            supplierId: string;
            quantity: number;
          }[]
        >`
          SELECT a.id, a.offer_id AS "offerId", a.group_id AS "groupId", g.supplier_id AS "supplierId", a.quantity
            FROM app.fulfillment_allocations a
            JOIN app.order_fulfillment_groups g ON g.id = a.group_id
           WHERE a.order_id = ${id}::uuid AND a.source_type = 'SUPPLIER' AND a.state = 'ACTIVE'
             AND a.id = ANY(${input.items.map((i) => i.allocationId)}::uuid[])`;
        if (found.length !== input.items.length) {
          throw notFound();
        }
        if (new Set(found.map((f) => f.groupId)).size !== 1) {
          throw conflict('mixed_suppliers');
        }
        const { groupId, supplierId } = found[0];
        const existing = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.supplier_purchase_orders
           WHERE supplier_id = ${supplierId}::uuid AND merchant_reference = ${input.merchantReference}`;
        if (existing.length > 0) {
          const same = await this.sameItems(tx, existing[0].id, input);
          if (!same) {
            throw conflict('merchant_reference_conflict');
          }
          return {
            purchaseOrder: await this.purchaseOrder(tx, existing[0].id),
            replayed: true,
          };
        }
        const busy = await tx.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM app.supplier_purchase_order_items i
            JOIN app.supplier_purchase_orders p ON p.id = i.purchase_order_id
           WHERE i.allocation_id = ANY(${input.items.map((i) => i.allocationId)}::uuid[])
             AND p.status <> 'REJECTED'`;
        if (Number(busy[0].n) > 0) {
          throw conflict('already_ordered');
        }
        const made = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO app.supplier_purchase_orders (supplier_id, order_id, group_id, merchant_reference, created_by, updated_at)
          VALUES (${supplierId}::uuid, ${id}::uuid, ${groupId}::uuid, ${input.merchantReference}, ${actor}::uuid, now())
          RETURNING id`;
        for (const item of input.items) {
          const alloc = found.find((f) => f.id === item.allocationId);
          await tx.$executeRaw`
            INSERT INTO app.supplier_purchase_order_items (purchase_order_id, allocation_id, offer_id, quantity, unit_cost_fils, currency)
            VALUES (${made[0].id}::uuid, ${item.allocationId}::uuid, ${alloc?.offerId}::uuid, ${item.quantity}, 1, 'JOD')`;
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: id,
          action: 'supplier_po_create',
          details: { lines: input.items.length },
        });
        return {
          purchaseOrder: await this.purchaseOrder(tx, made[0].id),
          replayed: false,
        };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async confirm(actor: string, poId: string, input: ConfirmationInput) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const item = await this.poItem(tx, poId, input.itemId);
        await tx.$executeRaw`
          INSERT INTO app.supplier_confirmations (purchase_order_item_id, accepted_quantity, confirmed_unit_cost_fils, evidence_reference, confirmed_by)
          VALUES (${input.itemId}::uuid, ${input.acceptedQuantity}, ${input.confirmedUnitCostFils}, ${input.evidenceReference}, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: item.orderId,
          action: 'supplier_confirm',
          details: { accepted: input.acceptedQuantity },
        });
        return this.purchaseOrder(tx, poId);
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async fail(actor: string, poId: string, input: FailureInput) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const item = await this.poItem(tx, poId, input.itemId);
        await tx.$executeRaw`
          INSERT INTO app.supplier_failures (purchase_order_item_id, reason, affected_quantity, evidence_reference, recorded_by)
          VALUES (${input.itemId}::uuid, ${input.reason}::app.supplier_failure_reason, ${input.affectedQuantity}, ${input.evidenceReference}, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: item.orderId,
          action: 'supplier_failure',
          details: { reason: input.reason },
        });
        return this.purchaseOrder(tx, poId);
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async mark(actor: string, poId: string, status: 'UNKNOWN' | 'ESCALATED') {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await tx.$executeRaw`SELECT app.supplier_staff_check(${actor}::uuid)`;
        const from =
          status === 'UNKNOWN'
            ? ['AWAITING_CONFIRMATION']
            : ['AWAITING_CONFIRMATION', 'UNKNOWN'];
        const rows = await tx.$queryRaw<{ orderId: string }[]>`
          UPDATE app.supplier_purchase_orders SET status = ${status}::app.supplier_status, updated_at = now()
           WHERE id = ${poId}::uuid AND status::text = ANY(${from}::text[])
          RETURNING order_id AS "orderId"`;
        if (rows.length === 0) {
          const present = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM app.supplier_purchase_orders WHERE id = ${poId}::uuid`;
          throw present.length === 0
            ? notFound()
            : conflict('invalid_transition');
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: rows[0].orderId,
          action: `supplier_po_${status.toLowerCase()}`,
        });
        return this.purchaseOrder(tx, poId);
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async replace(
    actor: string,
    reference: string,
    input: ReplacementInput,
  ): Promise<{ order: OrderView; version: number }> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await tx.$executeRaw`SELECT app.supplier_staff_check(${actor}::uuid)`;
        const id = await this.supplierOrder(tx, reference);
        const locked = await tx.$queryRaw<{ payment: string }[]>`
          SELECT payment_status::text AS payment FROM app.orders
           WHERE id = ${id}::uuid AND status = 'OPEN' FOR UPDATE`;
        if (locked.length === 0) {
          throw conflict('order_closed');
        }
        if (
          !['AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER'].includes(
            locked[0].payment,
          )
        ) {
          throw conflict('payment_started');
        }
        const previous = await tx.$queryRaw<
          {
            number: number;
            method: string;
            address: Buffer | null;
            keyVersion: number | null;
            notice: string | null;
            currency: Currency;
            country: string | null;
          }[]
        >`
          SELECT version_number AS number, delivery_method::text AS method,
                 address_ciphertext AS address, address_key_version AS "keyVersion",
                 delivery_fee_notice_version AS notice, currency,
                 destination_country AS country
            FROM app.order_versions WHERE order_id = ${id}::uuid
           ORDER BY version_number DESC LIMIT 1`;
        const old = previous[0];
        const lines = await priceLines(tx, input.items, old.currency);
        const total = lines.reduce(
          (sum, l) => sum + l.amount * BigInt(l.quantity),
          0n,
        );
        await this.release(tx, id);
        const number = old.number + 1;
        await tx.$executeRaw`
          INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, products_total_fils, currency, destination_country, consented_at)
          VALUES (${id}::uuid, ${number}, ${old.method}::app.delivery_method,
                  ${old.address === null ? null : new Uint8Array(old.address)}, ${old.keyVersion},
                  ${old.notice}, ${total}, ${old.currency}, ${old.country}, now())`;
        for (const l of lines) {
          await tx.$executeRaw`
            INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils)
            VALUES ((SELECT id FROM app.order_versions WHERE order_id = ${id}::uuid AND version_number = ${number}),
                    ${l.variantId}::uuid, ${l.priceId}::uuid, ${l.sku}, ${l.nameAr}, ${l.nameEn},
                    ${l.quantity}, ${l.amount}, ${l.amount * BigInt(l.quantity)})`;
        }
        await allocateOrder(tx, id);
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: id,
          action: 'order_version',
          details: {
            version: number,
            lines: lines.length,
            evidence: input.evidenceReference,
          },
        });
        return { order: await loadOrderView(tx, id), version: number };
      });
    } catch (error) {
      if (error instanceof AllocationError) {
        throw conflict(
          error.reason === 'insufficient_stock'
            ? 'insufficient_stock'
            : 'unavailable',
        );
      }
      return mapError(error, RULES);
    }
  }

  private async release(tx: Tx, orderId: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE app.stock_reservations r SET status = 'RELEASED', updated_at = now()
        FROM app.fulfillment_allocations a
       WHERE a.id = r.allocation_id AND a.order_id = ${orderId}::uuid
         AND r.status IN ('ACTIVE', 'EXTENDED')`;
    await tx.$executeRaw`
      UPDATE app.fulfillment_allocations SET state = 'SUPERSEDED', updated_at = now()
       WHERE order_id = ${orderId}::uuid AND state = 'ACTIVE'`;
  }

  private async supplierOrder(tx: Tx, reference: string): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT o.id FROM app.orders o
       WHERE o.reference = ${reference} AND EXISTS (
         SELECT 1 FROM app.fulfillment_allocations a
          WHERE a.order_id = o.id AND a.source_type = 'SUPPLIER' AND a.state = 'ACTIVE')`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0].id;
  }

  private async allocation(
    tx: Tx,
    orderId: string,
    allocationId: string,
  ): Promise<{ offerId: string; quantity: number }> {
    const rows = await tx.$queryRaw<{ offerId: string; quantity: number }[]>`
      SELECT offer_id AS "offerId", quantity FROM app.fulfillment_allocations
       WHERE id = ${allocationId}::uuid AND order_id = ${orderId}::uuid
         AND source_type = 'SUPPLIER' AND state = 'ACTIVE'`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0];
  }

  private async poItem(
    tx: Tx,
    poId: string,
    itemId: string,
  ): Promise<{ orderId: string }> {
    const rows = await tx.$queryRaw<{ orderId: string }[]>`
      SELECT p.order_id AS "orderId"
        FROM app.supplier_purchase_order_items i
        JOIN app.supplier_purchase_orders p ON p.id = i.purchase_order_id
       WHERE i.id = ${itemId}::uuid AND p.id = ${poId}::uuid`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0];
  }

  private async sameItems(
    tx: Tx,
    poId: string,
    input: PurchaseOrderInput,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<
      { allocationId: string; quantity: number }[]
    >`
      SELECT allocation_id AS "allocationId", quantity
        FROM app.supplier_purchase_order_items WHERE purchase_order_id = ${poId}::uuid`;
    return (
      rows.length === input.items.length &&
      input.items.every((i) =>
        rows.some(
          (r) => r.allocationId === i.allocationId && r.quantity === i.quantity,
        ),
      )
    );
  }

  private async detail(tx: Tx, id: string): Promise<SupplierOrderDetail> {
    const lines = await tx.$queryRaw<
      {
        id: string;
        quantity: number;
        supplierId: string;
        code: string;
        nameEn: string;
        offerId: string;
        externalSku: string;
        sku: string;
        result: string | null;
        available: number | null;
        checkedAt: Date | null;
      }[]
    >`
      SELECT a.id, a.quantity, s.id AS "supplierId", s.code, s.name_en AS "nameEn",
             so.id AS "offerId", so.external_sku AS "externalSku", v.sku,
             lc.result::text AS result, lc.available_quantity AS available, lc.checked_at AS "checkedAt"
        FROM app.fulfillment_allocations a
        JOIN app.order_fulfillment_groups g ON g.id = a.group_id
        JOIN app.suppliers s ON s.id = g.supplier_id
        JOIN app.supplier_offers so ON so.id = a.offer_id
        JOIN app.product_variants v ON v.id = a.variant_id
        LEFT JOIN LATERAL (
          SELECT result, available_quantity, checked_at FROM app.supplier_availability_checks c
           WHERE c.order_id = a.order_id AND c.offer_id = a.offer_id
           ORDER BY c.checked_at DESC, c.id DESC LIMIT 1) lc ON true
       WHERE a.order_id = ${id}::uuid AND a.source_type = 'SUPPLIER' AND a.state = 'ACTIVE'
       ORDER BY a.id`;
    const pos = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.supplier_purchase_orders WHERE order_id = ${id}::uuid ORDER BY created_at, id`;
    const purchaseOrders: PurchaseOrderView[] = [];
    for (const po of pos) {
      purchaseOrders.push(await this.purchaseOrder(tx, po.id));
    }
    return {
      id,
      order: await loadOrderView(tx, id),
      lines: lines.map((l) => ({
        allocationId: l.id,
        quantity: l.quantity,
        supplier: { id: l.supplierId, code: l.code, nameEn: l.nameEn },
        offerId: l.offerId,
        externalSku: l.externalSku,
        sku: l.sku,
        latestCheck:
          l.result === null || l.checkedAt === null
            ? null
            : {
                result: l.result,
                availableQuantity: l.available,
                checkedAt: l.checkedAt.toISOString(),
              },
      })),
      purchaseOrders,
    };
  }

  private async purchaseOrder(
    tx: Tx,
    poId: string,
  ): Promise<PurchaseOrderView> {
    const head = await tx.$queryRaw<
      { id: string; supplierId: string; ref: string; status: string }[]
    >`
      SELECT id, supplier_id AS "supplierId", merchant_reference AS ref, status::text AS status
        FROM app.supplier_purchase_orders WHERE id = ${poId}::uuid`;
    const items = await tx.$queryRaw<
      {
        id: string;
        allocationId: string;
        quantity: number;
        unit: bigint;
        accepted: number | null;
        confirmedUnit: bigint | null;
        evidence: string | null;
        confirmedAt: Date | null;
      }[]
    >`
      SELECT i.id, i.allocation_id AS "allocationId", i.quantity, i.unit_cost_fils AS unit,
             c.accepted_quantity AS accepted, c.confirmed_unit_cost_fils AS "confirmedUnit",
             c.evidence_reference AS evidence, c.confirmed_at AS "confirmedAt"
        FROM app.supplier_purchase_order_items i
        LEFT JOIN app.supplier_confirmations c ON c.purchase_order_item_id = i.id
       WHERE i.purchase_order_id = ${poId}::uuid ORDER BY i.id`;
    const failures = await tx.$queryRaw<
      {
        item: string;
        reason: string;
        quantity: number;
        evidence: string;
        recordedAt: Date;
      }[]
    >`
      SELECT f.purchase_order_item_id AS item, f.reason::text AS reason, f.affected_quantity AS quantity,
             f.evidence_reference AS evidence, f.recorded_at AS "recordedAt"
        FROM app.supplier_failures f
        JOIN app.supplier_purchase_order_items i ON i.id = f.purchase_order_item_id
       WHERE i.purchase_order_id = ${poId}::uuid ORDER BY f.recorded_at, f.id`;
    return {
      id: head[0].id,
      supplierId: head[0].supplierId,
      merchantReference: head[0].ref,
      status: head[0].status,
      items: items.map((i) => ({
        id: i.id,
        allocationId: i.allocationId,
        quantity: i.quantity,
        unitCostFils: Number(i.unit),
        confirmation:
          i.accepted === null ||
          i.confirmedUnit === null ||
          i.evidence === null ||
          i.confirmedAt === null
            ? null
            : {
                acceptedQuantity: i.accepted,
                confirmedUnitCostFils: Number(i.confirmedUnit),
                priceDifferenceFils: Number(i.confirmedUnit) - Number(i.unit),
                evidenceReference: i.evidence,
                confirmedAt: i.confirmedAt.toISOString(),
              },
        failures: failures
          .filter((f) => f.item === i.id)
          .map((f) => ({
            reason: f.reason,
            affectedQuantity: f.quantity,
            evidenceReference: f.evidence,
            recordedAt: f.recordedAt.toISOString(),
          })),
      })),
    };
  }
}
