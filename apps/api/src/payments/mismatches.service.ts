import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound, type Rule } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { lockOrder } from './claims.service.js';
import type { CancelReason, ExceptionQuery } from './mismatches.input.js';
import { summary } from './verifications.service.js';

type Tx = Prisma.TransactionClient;

const RULES: Rule[] = [
  ['order is not an open underpaid order', 'not_underpaid'],
  ['no active payment policy', 'no_payment_policy'],
];

export type NoticeView = {
  notifiedAt: string;
  noticeDeadlineAt: string;
  settlementDeadlineAt: string | null;
  replayed: boolean;
};

export type ExceptionItem = {
  reference: string;
  kind: string;
  outcome: string;
  requiredFils: number;
  receivedFils: number;
  differenceFils: number;
  currency: string;
  credits: number;
  firstMismatchAt: string;
  settlementDeadlineAt: string | null;
  windowElapsed: boolean;
  notice: { notifiedAt: string; notifiedBy: string } | null;
  paymentStatus: string;
  orderStatus: string;
};

@Injectable()
export class MismatchesService {
  constructor(private readonly prisma: PrismaService) {}

  async notice(actor: string, reference: string): Promise<NoticeView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await lockOrder(tx, reference);
        await tx.$executeRaw`
          INSERT INTO app.underpayment_notices (order_id, policy_id, notified_by, deadline_at)
          VALUES (${order.id}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, ${actor}::uuid, now() + interval '1 second')`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: order.id,
          action: 'payment.underpayment_notice',
        });
        const made = await this.noticeOf(tx, order.id);
        if (made === null) {
          throw notFound();
        }
        return { ...made, replayed: false };
      });
    } catch (error) {
      if (databaseCode(error) === '23505') {
        const again = await runAsActor(
          this.prisma.client,
          actor,
          async (tx) => {
            const found = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM app.orders WHERE reference = ${reference}`;
            return found.length === 0 ? null : this.noticeOf(tx, found[0].id);
          },
        );
        if (again !== null) {
          return { ...again, replayed: true };
        }
      }
      return mapError(error, RULES);
    }
  }

  private async noticeOf(
    tx: Tx,
    orderId: string,
  ): Promise<Omit<NoticeView, 'replayed'> | null> {
    const rows = await tx.$queryRaw<
      { at: Date; deadline: Date; settle: Date | null }[]
    >`
      SELECT n.notified_at AS at, n.deadline_at AS deadline,
             (SELECT min(m.created_at) FROM app.payment_mismatches m WHERE m.order_id = n.order_id AND m.kind = 'UNDERPAID')
             + make_interval(mins => (SELECT settlement_window_minutes FROM app.payment_policies p WHERE p.id = n.policy_id)) AS settle
        FROM app.underpayment_notices n WHERE n.order_id = ${orderId}::uuid`;
    return rows.length === 0
      ? null
      : {
          notifiedAt: rows[0].at.toISOString(),
          noticeDeadlineAt: rows[0].deadline.toISOString(),
          settlementDeadlineAt: rows[0].settle?.toISOString() ?? null,
        };
  }

  async exceptions(
    actor: string,
    query: ExceptionQuery,
  ): Promise<{ items: ExceptionItem[]; total: number }> {
    const kind = query.kind ?? null;
    const outcome = query.outcome ?? null;
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          reference: string;
          payment: string;
          status: string;
          required: bigint;
          received: bigint;
          currency: string;
          credits: bigint;
          first: Date;
          lastKind: string | null;
          settle: Date | null;
          noticeAt: Date | null;
          noticeBy: string | null;
          elapsed: boolean;
          count: bigint;
        }[]
      >`
        WITH ex AS (
          SELECT o.id, o.reference, o.created_at AS created, o.payment_status::text AS payment, o.status::text AS status,
                 (SELECT products_total_fils FROM app.order_versions v WHERE v.order_id = o.id ORDER BY version_number DESC LIMIT 1) AS required,
                 (SELECT currency FROM app.order_versions v WHERE v.order_id = o.id ORDER BY version_number DESC LIMIT 1) AS currency,
                 coalesce((SELECT sum(amount_fils) FROM app.wallet_credit_verifications c WHERE c.order_id = o.id), 0) AS received,
                 (SELECT count(*) FROM app.wallet_credit_verifications c WHERE c.order_id = o.id) AS credits,
                 (SELECT min(m.created_at) FROM app.payment_mismatches m WHERE m.order_id = o.id) AS first,
                 (SELECT m.kind::text FROM app.payment_mismatches m WHERE m.order_id = o.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_kind,
                 (SELECT min(m.created_at) FROM app.payment_mismatches m WHERE m.order_id = o.id AND m.kind = 'UNDERPAID')
                 + make_interval(mins => (SELECT settlement_window_minutes FROM app.payment_policies p
                                          WHERE p.active_from <= clock_timestamp() ORDER BY p.active_from DESC, p.version DESC LIMIT 1)) AS settle,
                 n.notified_at, n.notified_by
            FROM app.orders o LEFT JOIN app.underpayment_notices n ON n.order_id = o.id
           WHERE o.payment_status = 'REFUND_DUE'
              OR EXISTS (SELECT 1 FROM app.payment_mismatches m WHERE m.order_id = o.id)),
        shaped AS (
          SELECT ex.*,
                 CASE WHEN payment = 'REFUND_DUE' THEN 'REFUND_DUE' ELSE last_kind END AS kind,
                 CASE WHEN payment = 'REFUND_DUE' THEN 'REFUND_DUE'
                      WHEN payment = 'UNDERPAID' THEN 'OPEN'
                      WHEN payment = 'OVERPAID' THEN 'EXCESS_PENDING'
                      ELSE 'SETTLED' END AS outcome
            FROM ex)
        SELECT reference, payment, status, required, received, currency, credits,
               coalesce("first", created) AS "first", kind AS "lastKind", settle,
               notified_at AS "noticeAt", notified_by AS "noticeBy",
               (settle IS NOT NULL AND settle <= clock_timestamp()) AS elapsed,
               count(*) OVER () AS count
          FROM shaped
         WHERE (${kind}::text IS NULL OR kind = ${kind})
           AND (${outcome}::text IS NULL OR outcome = ${outcome})
         ORDER BY "first" DESC, reference
         LIMIT ${query.limit} OFFSET ${query.offset}`;
      const items: ExceptionItem[] = [];
      for (const r of rows) {
        const required = Number(r.required);
        const received = Number(r.received);
        const underpaid = r.payment === 'UNDERPAID';
        items.push({
          reference: r.reference,
          kind: r.lastKind ?? 'REFUND_DUE',
          outcome:
            r.payment === 'REFUND_DUE'
              ? 'REFUND_DUE'
              : underpaid
                ? 'OPEN'
                : r.payment === 'OVERPAID'
                  ? 'EXCESS_PENDING'
                  : 'SETTLED',
          requiredFils: required,
          receivedFils: received,
          differenceFils: received - required,
          currency: r.currency,
          credits: Number(r.credits),
          firstMismatchAt: r.first.toISOString(),
          settlementDeadlineAt: underpaid
            ? (r.settle?.toISOString() ?? null)
            : null,
          windowElapsed: underpaid && r.elapsed,
          notice:
            r.noticeAt === null || r.noticeBy === null
              ? null
              : {
                  notifiedAt: r.noticeAt.toISOString(),
                  notifiedBy: r.noticeBy,
                },
          paymentStatus: r.payment,
          orderStatus: r.status,
        });
      }
      return {
        items,
        total: rows.length === 0 ? 0 : Number(rows[0].count),
      };
    });
  }

  async cancel(
    actor: string,
    reference: string,
    reason: CancelReason,
  ): Promise<{
    reference: string;
    status: string;
    paymentStatus: string;
    receivedFils: number;
    currency: string;
    reason: CancelReason;
  }> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await lockOrder(tx, reference);
        if (order.status !== 'OPEN') {
          throw conflict('order_closed');
        }
        const pay = await summary(tx, order.id);
        if (
          pay.paymentStatus === 'PAID_VERIFIED' ||
          pay.paymentStatus === 'OVERPAID'
        ) {
          throw conflict('paid_order');
        }
        if (reason === 'NOT_PAID') {
          if (pay.receivedFils > 0) {
            throw conflict('has_credits');
          }
        } else {
          if (pay.paymentStatus !== 'UNDERPAID') {
            throw conflict('not_underpaid');
          }
          const due = await tx.$queryRaw<{ elapsed: boolean | null }[]>`
            SELECT (min(m.created_at) + make_interval(mins => (
                      SELECT settlement_window_minutes FROM app.payment_policies p
                       WHERE p.active_from <= clock_timestamp() ORDER BY p.active_from DESC, p.version DESC LIMIT 1))
                    <= clock_timestamp()) AS elapsed
              FROM app.payment_mismatches m WHERE m.order_id = ${order.id}::uuid AND m.kind = 'UNDERPAID'`;
          if (due[0]?.elapsed !== true) {
            throw conflict('window_open');
          }
        }
        await tx.$executeRaw`
          UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = ${order.id}::uuid`;
        const after = await summary(tx, order.id);
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: order.id,
          action: 'order.cancel',
          details: { reason, receivedFils: after.receivedFils },
        });
        return {
          reference,
          status: 'CANCELLED',
          paymentStatus: after.paymentStatus,
          receivedFils: after.receivedFils,
          currency: after.currency,
          reason,
        };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }
}
