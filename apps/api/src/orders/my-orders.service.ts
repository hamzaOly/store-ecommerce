import { Injectable } from '@nestjs/common';
import { notFound } from '../admin/errors.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { loadOrderView, type OrderView } from './order-view.js';

export type OrderSummary = {
  reference: string;
  status: string;
  paymentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  createdAt: string;
};

export type MyOrder = { order: OrderView; financeWhatsappE164: string | null };

@Injectable()
export class MyOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string): Promise<{ items: OrderSummary[] }> {
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          reference: string;
          status: string;
          payment: string;
          method: string;
          total: bigint;
          currency: string;
          createdAt: Date;
        }[]
      >`
        SELECT o.reference, o.status::text AS status, o.payment_status::text AS payment,
               v.delivery_method::text AS method, v.products_total_fils AS total, v.currency,
               o.created_at AS "createdAt"
          FROM app.orders o
          JOIN LATERAL (
            SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
          ) v ON true
         WHERE o.user_id = ${userId}::uuid
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT 50`;
      return {
        items: rows.map((r) => ({
          reference: r.reference,
          status: r.status,
          paymentStatus: r.payment,
          deliveryMethod: r.method,
          productsTotalFils: Number(r.total),
          currency: r.currency,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    });
  }

  get(userId: string, reference: string): Promise<MyOrder> {
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const id = await this.own(tx, userId, reference);
      const policy = await tx.$queryRaw<{ number: string }[]>`
        SELECT finance_whatsapp_e164 AS number FROM app.contact_channel_policies
         WHERE active_from <= now() ORDER BY active_from DESC, version DESC LIMIT 1`;
      return {
        order: await loadOrderView(tx, id),
        financeWhatsappE164: policy[0]?.number ?? null,
      };
    });
  }

  linkOpened(userId: string, reference: string): Promise<void> {
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const id = await this.own(tx, userId, reference);
      await tx.$executeRaw`INSERT INTO app.chat_link_events (order_id) VALUES (${id}::uuid)`;
    });
  }

  private async own(
    tx: Prisma.TransactionClient,
    userId: string,
    reference: string,
  ): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.orders WHERE reference = ${reference} AND user_id = ${userId}::uuid`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0].id;
  }
}
