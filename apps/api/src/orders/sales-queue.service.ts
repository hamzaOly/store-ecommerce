import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { amountText } from '../money/currency.js';
import { loadOrderView, type OrderView } from './order-view.js';
import type { SalesQuery } from './sales-queue.input.js';

type Tx = Prisma.TransactionClient;

export type SalesItem = {
  reference: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  handedAt: string;
};

export type SalesDetail = {
  id: string;
  order: OrderView;
  handedAt: string;
  salesLinkOpens: { count: number; lastOpenedAt: string | null };
};

export type SalesMessage = { toE164: string | null; text: string };

@Injectable()
export class SalesQueueService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    actor: string,
    query: SalesQuery,
  ): Promise<{ items: SalesItem[]; total: number }> {
    const fulfillment = query.fulfillment ?? null;
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          reference: string;
          status: string;
          payment: string;
          fulfillment: string;
          method: string;
          total: bigint;
          currency: string;
          handedAt: Date;
          count: bigint;
        }[]
      >`
        SELECT o.reference, o.status::text AS status, o.payment_status::text AS payment,
               o.fulfillment_status::text AS fulfillment, v.delivery_method::text AS method,
               v.products_total_fils AS total, v.currency, h.handed_at AS "handedAt",
               count(*) OVER () AS count
          FROM app.sales_handoffs h
          JOIN app.orders o ON o.id = h.order_id
          JOIN LATERAL (
            SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
          ) v ON true
         WHERE (${fulfillment}::text IS NULL OR o.fulfillment_status::text = ${fulfillment})
         ORDER BY h.handed_at DESC, o.id DESC
         LIMIT ${query.limit} OFFSET ${query.offset}`;
      return {
        items: rows.map((r) => ({
          reference: r.reference,
          status: r.status,
          paymentStatus: r.payment,
          fulfillmentStatus: r.fulfillment,
          deliveryMethod: r.method,
          productsTotalFils: Number(r.total),
          currency: r.currency,
          handedAt: r.handedAt.toISOString(),
        })),
        total: rows.length === 0 ? 0 : Number(rows[0].count),
      };
    });
  }

  get(actor: string, reference: string): Promise<SalesDetail> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const found = await this.handedOver(tx, reference);
      if (found === null) {
        throw notFound();
      }
      const opens = await tx.$queryRaw<{ n: bigint; last: Date | null }[]>`
        SELECT count(*) AS n, max(opened_at) AS last FROM app.sales_link_events WHERE order_id = ${found.id}::uuid`;
      return {
        id: found.id,
        order: await loadOrderView(tx, found.id),
        handedAt: found.handedAt.toISOString(),
        salesLinkOpens: {
          count: Number(opens[0].n),
          lastOpenedAt: opens[0].last?.toISOString() ?? null,
        },
      };
    });
  }

  message(actor: string, reference: string): Promise<SalesMessage> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const id = await this.paidOrder(tx, reference);
      const order = await loadOrderView(tx, id);
      const policy = await tx.$queryRaw<{ number: string }[]>`
        SELECT sales_whatsapp_e164 AS number FROM app.contact_channel_policies
         WHERE active_from <= now() ORDER BY active_from DESC, version DESC LIMIT 1`;
      const lines = order.items.map(
        (i) => `- ${i.quantity} x ${i.sku} (${i.nameEn})`,
      );
      return {
        toE164: policy[0]?.number ?? null,
        text: [
          'Paid order ready for Sales',
          `Order: ${order.reference}`,
          `Total: ${amountText(order.productsTotalFils, order.currency)} ${order.currency} (products only)`,
          `Fulfilment: ${order.deliveryMethod === 'DELIVERY' ? `Delivery to ${order.destinationCountry}` : 'Pickup'}`,
          'Items:',
          ...lines,
          'Contact details are in the Sales dashboard.',
        ].join('\n'),
      };
    });
  }

  async linkOpened(actor: string, reference: string): Promise<void> {
    try {
      await runAsActor(this.prisma.client, actor, async (tx) => {
        const id = await this.paidOrder(tx, reference);
        await tx.$executeRaw`
          INSERT INTO app.sales_link_events (order_id, opened_by) VALUES (${id}::uuid, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: id,
          action: 'sales_link_opened',
        });
      });
    } catch (error) {
      mapError(error);
    }
  }

  private async handedOver(
    tx: Tx,
    reference: string,
  ): Promise<{ id: string; handedAt: Date } | null> {
    const rows = await tx.$queryRaw<{ id: string; handedAt: Date }[]>`
      SELECT o.id, h.handed_at AS "handedAt"
        FROM app.orders o JOIN app.sales_handoffs h ON h.order_id = o.id
       WHERE o.reference = ${reference}`;
    return rows[0] ?? null;
  }

  private async paidOrder(tx: Tx, reference: string): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string; handed: boolean }[]>`
      SELECT o.id, EXISTS (SELECT 1 FROM app.sales_handoffs h WHERE h.order_id = o.id) AS handed
        FROM app.orders o WHERE o.reference = ${reference}`;
    if (rows.length === 0) {
      throw notFound();
    }
    if (!rows[0].handed) {
      throw conflict('not_paid');
    }
    return rows[0].id;
  }
}
