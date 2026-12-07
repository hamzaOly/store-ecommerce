import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound, type Rule } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export type FulfilmentStep = 'prepared' | 'out' | 'delivered';

export type FulfilmentResult = {
  reference: string;
  fulfillmentStatus: string;
};

type Locked = {
  id: string;
  status: string;
  fulfillment: string;
  method: 'PICKUP' | 'DELIVERY';
  handed: boolean;
};

const RULES: Rule[] = [
  ['warehouse allocation is not sold', 'not_ready'],
  ['shipment exceeds available allocation quantity', 'not_ready'],
  ['shipment has no items', 'not_ready'],
  ['reservation confirmation requires verified payment', 'not_paid'],
  ['invalid fulfilment transition', 'wrong_step'],
  ['invalid shipment transition', 'wrong_step'],
];

const FROM: Record<FulfilmentStep, Record<Locked['method'], string | null>> = {
  prepared: { PICKUP: 'SALES_REVIEW', DELIVERY: 'SALES_REVIEW' },
  out: { PICKUP: 'READY_FOR_PICKUP', DELIVERY: 'READY_FOR_DELIVERY' },
  delivered: { PICKUP: null, DELIVERY: 'HANDED_OFF' },
};

const TO: Record<FulfilmentStep, Record<Locked['method'], string>> = {
  prepared: { PICKUP: 'READY_FOR_PICKUP', DELIVERY: 'READY_FOR_DELIVERY' },
  out: { PICKUP: 'DELIVERED', DELIVERY: 'HANDED_OFF' },
  delivered: { PICKUP: 'DELIVERED', DELIVERY: 'DELIVERED' },
};

@Injectable()
export class FulfilmentService {
  constructor(private readonly prisma: PrismaService) {}

  async advance(
    actor: string,
    reference: string,
    step: FulfilmentStep,
  ): Promise<FulfilmentResult> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await lock(tx, reference);
        if (!order.handed) {
          throw conflict('not_paid');
        }
        if (order.status !== 'OPEN') {
          throw conflict('order_closed');
        }
        if (FROM[step][order.method] !== order.fulfillment) {
          throw conflict('wrong_step');
        }
        const next = TO[step][order.method];
        let shipment: string | null = null;
        if (step === 'out') {
          shipment = await shipOut(tx, actor, order);
        }
        if (step === 'delivered') {
          shipment = await arrive(tx, actor, order.id);
        }
        await tx.$executeRaw`
          UPDATE app.orders SET fulfillment_status = ${next}::app.fulfillment_status, updated_at = now()
           WHERE id = ${order.id}::uuid`;
        const details = {
          from: order.fulfillment,
          to: next,
          method: order.method,
          shipmentId: shipment,
        };
        if (step === 'prepared') {
          await recordAudit(tx, {
            actorId: actor,
            entityType: 'order',
            entityId: order.id,
            action: 'fulfilment.prepared',
            details,
          });
        } else if (step === 'out') {
          await recordAudit(tx, {
            actorId: actor,
            entityType: 'order',
            entityId: order.id,
            action: 'fulfilment.out',
            details,
          });
        } else {
          await recordAudit(tx, {
            actorId: actor,
            entityType: 'order',
            entityId: order.id,
            action: 'fulfilment.delivered',
            details,
          });
        }
        return { reference, fulfillmentStatus: next };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }
}

async function lock(tx: Tx, reference: string): Promise<Locked> {
  const rows = await tx.$queryRaw<Locked[]>`
    SELECT o.id, o.status::text AS status, o.fulfillment_status::text AS fulfillment,
           (SELECT v.delivery_method::text FROM app.order_versions v
             WHERE v.order_id = o.id ORDER BY v.version_number DESC LIMIT 1) AS method,
           EXISTS (SELECT 1 FROM app.sales_handoffs h WHERE h.order_id = o.id) AS handed
      FROM app.orders o WHERE o.reference = ${reference} FOR UPDATE`;
  if (rows.length === 0) {
    throw notFound();
  }
  return rows[0];
}

async function shipOut(tx: Tx, actor: string, order: Locked): Promise<string> {
  await tx.$executeRaw`
    UPDATE app.stock_reservations r SET status = 'CONFIRMED', updated_at = now()
      FROM app.fulfillment_allocations a
     WHERE a.id = r.allocation_id AND a.order_id = ${order.id}::uuid AND a.state = 'ACTIVE'
       AND r.status IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION')`;
  const created = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.shipments (order_id, delivery_method, created_by, updated_at)
    VALUES (${order.id}::uuid, ${order.method}::app.delivery_method, ${actor}::uuid, now())
    RETURNING id`;
  const shipment = created[0].id;
  await tx.$executeRaw`
    INSERT INTO app.shipment_items (shipment_id, allocation_id, quantity)
    SELECT ${shipment}::uuid, a.id, a.quantity
      FROM app.fulfillment_allocations a
     WHERE a.order_id = ${order.id}::uuid AND a.state = 'ACTIVE'
     ORDER BY a.id`;
  const status = order.method === 'PICKUP' ? 'DELIVERED' : 'HANDED_OFF';
  await tx.$executeRaw`
    INSERT INTO app.tracking_events (shipment_id, status, occurred_at, recorded_by)
    VALUES (${shipment}::uuid, ${status}::app.shipment_status, now(), ${actor}::uuid)`;
  return shipment;
}

async function arrive(tx: Tx, actor: string, order: string): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.shipments
     WHERE order_id = ${order}::uuid AND status = 'HANDED_OFF'
     ORDER BY created_at DESC LIMIT 1`;
  if (rows.length === 0) {
    throw conflict('wrong_step');
  }
  await tx.$executeRaw`
    INSERT INTO app.tracking_events (shipment_id, status, occurred_at, recorded_by)
    VALUES (${rows[0].id}::uuid, 'DELIVERED', now(), ${actor}::uuid)`;
  return rows[0].id;
}
