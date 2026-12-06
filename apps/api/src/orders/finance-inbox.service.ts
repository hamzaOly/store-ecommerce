import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { mapError, notFound, type Rule } from '../admin/errors.js';
import { invalid } from '../auth/body.js';
import { recordAudit } from '../audit/audit-trail.js';
import { PhoneFormatError, PhoneIndex } from '../crypto/phone.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { InboxQuery } from './finance-inbox.input.js';
import { loadDeadlines, type Deadline } from './deadline.js';
import { holdState, loadOrderView, type OrderView } from './order-view.js';

const RULES: Rule[] = [
  ['order is not open', 'order_closed'],
  ['message_receipt_confirmations_matched_key', 'already_confirmed'],
];

export type InboxItem = {
  reference: string;
  status: string;
  communicationStatus: string;
  paymentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  createdAt: string;
  deadline: Deadline;
};

export type InboxDetail = {
  id: string;
  order: OrderView;
  deadline: Deadline;
  linkOpens: { count: number; lastOpenedAt: string | null };
  confirmations: {
    matched: boolean;
    confirmedBy: string;
    confirmedAt: string;
  }[];
};

@Injectable()
export class FinanceInboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly phones: PhoneIndex,
  ) {}

  list(
    actor: string,
    query: InboxQuery,
  ): Promise<{ items: InboxItem[]; total: number }> {
    const communication = query.communication ?? null;
    const payment = query.payment ?? null;
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          reference: string;
          status: string;
          communication: string;
          payment: string;
          method: string;
          total: bigint;
          currency: string;
          createdAt: Date;
          count: bigint;
        }[]
      >`
        SELECT o.id, o.reference, o.status::text AS status, o.communication_status::text AS communication,
               o.payment_status::text AS payment, v.delivery_method::text AS method,
               v.products_total_fils AS total, v.currency, o.created_at AS "createdAt",
               count(*) OVER () AS count
          FROM app.orders o
          JOIN LATERAL (
            SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
          ) v ON true
         WHERE (${communication}::text IS NULL OR o.communication_status::text = ${communication})
           AND (${payment}::text IS NULL OR o.payment_status::text = ${payment})
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ${query.limit} OFFSET ${query.offset}`;
      const deadlines = await loadDeadlines(
        tx,
        rows.map((r) => r.id),
      );
      return {
        items: rows.map((r) => ({
          reference: r.reference,
          status: r.status,
          communicationStatus: r.communication,
          paymentStatus: r.payment,
          deliveryMethod: r.method,
          productsTotalFils: Number(r.total),
          currency: r.currency,
          createdAt: r.createdAt.toISOString(),
          deadline: deadlines.get(r.id) ?? null,
        })),
        total: rows.length === 0 ? 0 : Number(rows[0].count),
      };
    });
  }

  get(actor: string, reference: string): Promise<InboxDetail> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const id = await this.find(tx, reference);
      const opens = await tx.$queryRaw<{ n: bigint; last: Date | null }[]>`
        SELECT count(*) AS n, max(opened_at) AS last FROM app.chat_link_events WHERE order_id = ${id}::uuid`;
      const confirmations = await tx.$queryRaw<
        { matched: boolean; by: string; at: Date }[]
      >`
        SELECT sender_phone_matched AS matched, confirmed_by AS by, confirmed_at AS at
          FROM app.message_receipt_confirmations
         WHERE order_id = ${id}::uuid ORDER BY confirmed_at, id`;
      const deadlines = await loadDeadlines(tx, [id]);
      return {
        id,
        order: await loadOrderView(tx, id),
        deadline: deadlines.get(id) ?? null,
        linkOpens: {
          count: Number(opens[0].n),
          lastOpenedAt: opens[0].last?.toISOString() ?? null,
        },
        confirmations: confirmations.map((c) => ({
          matched: c.matched,
          confirmedBy: c.by,
          confirmedAt: c.at.toISOString(),
        })),
      };
    });
  }

  async confirmReceipt(
    actor: string,
    reference: string,
    senderPhone: string,
  ): Promise<{
    matched: boolean;
    communicationStatus: string;
    holds: 'ACTIVE' | 'RELEASED' | 'NONE';
  }> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const id = await this.find(tx, reference);
        const known = await tx.$queryRaw<{ index: Buffer; version: number }[]>`
          SELECT o.phone_blind_index AS index, p.blind_index_key_version AS version
            FROM app.orders o JOIN app.user_phones p ON p.id = o.phone_id
           WHERE o.id = ${id}::uuid`;
        let matched: boolean;
        try {
          const sent = this.phones.at(senderPhone, known[0].version).index;
          matched =
            sent.length === known[0].index.length &&
            timingSafeEqual(sent, known[0].index);
        } catch (error) {
          if (error instanceof PhoneFormatError) {
            throw invalid();
          }
          throw error;
        }
        await tx.$executeRaw`
          INSERT INTO app.message_receipt_confirmations (order_id, sender_phone_matched, confirmed_by)
          VALUES (${id}::uuid, ${matched}, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: id,
          action: 'message_receipt',
          details: { matched },
        });
        const status = await tx.$queryRaw<{ s: string }[]>`
          SELECT communication_status::text AS s FROM app.orders WHERE id = ${id}::uuid`;
        const held = await holdState(tx, id);
        return {
          matched,
          communicationStatus: status[0].s,
          holds: held.holds,
        };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  private async find(
    tx: Prisma.TransactionClient,
    reference: string,
  ): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.orders WHERE reference = ${reference}`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0].id;
  }
}
