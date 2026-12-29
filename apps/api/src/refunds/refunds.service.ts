import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound, type Rule } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { activeWallet, lockOrder } from '../payments/claims.service.js';
import type { Currency } from '../money/currency.js';
import { EvidenceService } from '../payments/evidence.service.js';
import type {
  ExecutionInput,
  RefundPolicyInput,
  RefundQuery,
  RefundRequestInput,
} from './refunds.input.js';

type Tx = Prisma.TransactionClient;

const RULES: Rule[] = [
  ['refund exceeds verified credits', 'exceeds_credits'],
  ['requester cannot approve own refund', 'own_request'],
  ['refund is not awaiting finance approval', 'wrong_state'],
  ['refund is not awaiting owner approval', 'wrong_state'],
  ['invalid refund execution transition', 'wrong_state'],
  ['refund already has an outbound reference', 'reference_exists'],
  ['verified refund needs an outbound reference', 'reference_missing'],
  ['wallet method is not the active latest version', 'wallet_inactive'],
  [
    'refund destination is not a paying wallet',
    'destination_not_paying_wallet',
  ],
];

export type RefundView = {
  id: string;
  orderReference: string;
  requestKey: string;
  amountFils: number;
  currency: string;
  reason: string;
  status: string;
  ownerApprovalRequired: boolean;
  requestedBy: string;
  requestedAt: string;
  statusChangedAt: string;
  approvals: { kind: string; approvedBy: string; approvedAt: string }[];
  executions: {
    id: string;
    outcome: string;
    walletCode: string | null;
    outboundReference: string | null;
    hasProof: boolean;
    executedBy: string;
    executedAt: string;
  }[];
};

export type LateReturnView = {
  verificationId: string;
  orderReference: string;
  amountFils: number;
  currency: string;
  walletCode: string;
  transactionReference: string;
  creditedAt: string;
  recordedAt: string;
  returnRequested: boolean;
};

export type RefundPolicyView = {
  version: number;
  thresholdFils: number;
  activeFrom: string;
};

type Row = {
  id: string;
  reference: string;
  key: string;
  amount: bigint;
  currency: string;
  reason: string;
  status: string;
  required: boolean;
  by: string;
  at: Date;
  changed: Date;
};

async function orderStatus(tx: Tx, order: string): Promise<string> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT status::text AS status FROM app.orders WHERE id = ${order}::uuid FOR UPDATE`;
  return rows[0].status;
}

@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly evidence: EvidenceService,
  ) {}

  async request(
    actor: string,
    reference: string,
    input: RefundRequestInput,
  ): Promise<{ refund: RefundView; replayed: boolean }> {
    try {
      return await runAsActor(this.prisma.client, actor, (tx) =>
        this.create(tx, actor, reference, input),
      );
    } catch (error) {
      if (databaseCode(error) === '23505') {
        const again = await runAsActor(this.prisma.client, actor, (tx) =>
          this.replay(tx, reference, input),
        ).catch(() => null);
        if (again !== null) {
          return again;
        }
        throw conflict('request_key_reused');
      }
      return mapError(error, RULES);
    }
  }

  private async replay(
    tx: Tx,
    reference: string,
    input: RefundRequestInput,
  ): Promise<{ refund: RefundView; replayed: boolean } | null> {
    const rows = await tx.$queryRaw<
      { id: string; amount: bigint; reason: string }[]
    >`
      SELECT r.id, r.amount_fils AS amount, r.reason::text AS reason
        FROM app.refund_requests r JOIN app.orders o ON o.id = r.order_id
       WHERE o.reference = ${reference} AND r.request_key = ${input.requestKey}`;
    if (rows.length === 0) {
      return null;
    }
    if (
      (input.amountFils !== null &&
        Number(rows[0].amount) !== input.amountFils) ||
      rows[0].reason !== input.reason
    ) {
      throw conflict('request_key_reused');
    }
    return { refund: await this.view(tx, rows[0].id), replayed: true };
  }

  private async sameCurrency(
    tx: Tx,
    orderId: string,
    currency: Currency,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ currency: string }[]>`
      SELECT currency FROM app.order_versions
       WHERE order_id = ${orderId}::uuid ORDER BY version_number DESC LIMIT 1`;
    if (rows[0]?.currency !== currency) {
      throw conflict('currency_mismatch');
    }
  }

  private async create(
    tx: Tx,
    actor: string,
    reference: string,
    input: RefundRequestInput,
  ): Promise<{ refund: RefundView; replayed: boolean }> {
    const order = await lockOrder(tx, reference);
    const again = await this.replay(tx, reference, input);
    if (again !== null) {
      return again;
    }
    if (input.currency !== undefined) {
      await this.sameCurrency(tx, order.id, input.currency);
    }
    const amount = input.amountFils ?? (await this.shortage(tx, order.id));
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.refund_requests (order_id, request_key, amount_fils, reason, requested_by)
      VALUES (${order.id}::uuid, ${input.requestKey}, ${amount}, ${input.reason}::app.refund_reason, ${actor}::uuid)
      RETURNING id`;
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'refund',
      entityId: rows[0].id,
      action: 'refund.request',
      details: { amountFils: amount, reason: input.reason },
    });
    return { refund: await this.view(tx, rows[0].id), replayed: false };
  }

  private async shortage(tx: Tx, orderId: string): Promise<number> {
    const rows = await tx.$queryRaw<{ short: bigint; asked: bigint }[]>`
      SELECT coalesce((SELECT sum(f.affected_quantity::bigint * oi.unit_price_fils)
                         FROM app.supplier_failures f
                         JOIN app.supplier_purchase_order_items i ON i.id = f.purchase_order_item_id
                         JOIN app.fulfillment_allocations a ON a.id = i.allocation_id
                         JOIN app.order_items oi ON oi.id = a.order_item_id
                        WHERE a.order_id = ${orderId}::uuid), 0) AS short,
             coalesce((SELECT sum(amount_fils) FROM app.refund_requests
                        WHERE order_id = ${orderId}::uuid AND reason = 'SUPPLIER_SHORTAGE' AND status <> 'FAILED'), 0) AS asked`;
    const left = Number(rows[0].short) - Number(rows[0].asked);
    if (left <= 0) {
      throw conflict('no_shortage');
    }
    return left;
  }

  async approve(
    actor: string,
    id: string,
    kind: 'FINANCE' | 'OWNER',
  ): Promise<RefundView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await this.exists(tx, id);
        await tx.$executeRaw`
          INSERT INTO app.refund_approvals (request_id, kind, approved_by)
          VALUES (${id}::uuid, ${kind}::app.refund_approval_kind, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'refund',
          entityId: id,
          action:
            kind === 'FINANCE' ? 'refund.approve' : 'refund.approve_owner',
        });
        return this.view(tx, id);
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  async execute(
    actor: string,
    id: string,
    input: ExecutionInput,
  ): Promise<RefundView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await this.exists(tx, id);
        const before = await orderStatus(tx, order);
        const wallet =
          input.walletCode === null
            ? null
            : await activeWallet(tx, input.walletCode);
        const saved =
          input.proof === null
            ? null
            : await this.evidence.save(order, input.proof);
        await tx.$executeRaw`
          INSERT INTO app.refund_executions (request_id, outcome, wallet_method_id, wallet_code, outbound_reference, evidence_object_key, evidence_sha256, executed_by)
          VALUES (${id}::uuid, ${input.outcome}::app.refund_outcome, ${wallet?.id ?? null}::uuid, ${wallet?.code ?? null},
                  ${input.outboundReference}, ${saved?.key ?? null},
                  ${saved === null ? null : new Uint8Array(saved.sha256)}, ${actor}::uuid)`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'refund',
          entityId: id,
          action: 'refund.execute',
          details: { outcome: input.outcome, wallet: wallet?.code ?? null },
        });
        if (
          before === 'CANCELLED' &&
          (await orderStatus(tx, order)) === 'CLOSED'
        ) {
          await recordAudit(tx, {
            actorId: actor,
            entityType: 'order',
            entityId: order,
            action: 'order.closed',
            details: { reason: 'FULLY_REFUNDED', refundId: id },
          });
        }
        return this.view(tx, id);
      });
    } catch (error) {
      if (databaseCode(error) === '23505') {
        throw conflict('reference_reused');
      }
      return mapError(error, RULES);
    }
  }

  private async exists(tx: Tx, id: string): Promise<string> {
    const rows = await tx.$queryRaw<{ order: string }[]>`
      SELECT order_id AS "order" FROM app.refund_requests WHERE id = ${id}::uuid`;
    if (rows.length === 0) {
      throw notFound();
    }
    return rows[0].order;
  }

  private async view(tx: Tx, id: string): Promise<RefundView> {
    const rows = await tx.$queryRaw<Row[]>`
      SELECT r.id, o.reference, r.request_key AS key, r.amount_fils AS amount, r.reason::text AS reason,
             (SELECT currency FROM app.order_versions v WHERE v.order_id = o.id ORDER BY v.version_number DESC LIMIT 1) AS currency,
             r.status::text AS status, r.owner_approval_required AS required, r.requested_by AS by,
             r.requested_at AS at, r.status_changed_at AS changed
        FROM app.refund_requests r JOIN app.orders o ON o.id = r.order_id
       WHERE r.id = ${id}::uuid`;
    return this.shape(tx, rows[0]);
  }

  private async shape(tx: Tx, r: Row): Promise<RefundView> {
    const approvals = await tx.$queryRaw<
      { kind: string; by: string; at: Date }[]
    >`
      SELECT kind::text AS kind, approved_by AS by, approved_at AS at
        FROM app.refund_approvals WHERE request_id = ${r.id}::uuid ORDER BY approved_at, id`;
    const executions = await tx.$queryRaw<
      {
        id: string;
        outcome: string;
        wallet: string | null;
        reference: string | null;
        proof: string | null;
        by: string;
        at: Date;
      }[]
    >`
      SELECT id, outcome::text AS outcome, wallet_code AS wallet, outbound_reference AS reference,
             evidence_object_key AS proof, executed_by AS by, executed_at AS at
        FROM app.refund_executions WHERE request_id = ${r.id}::uuid ORDER BY executed_at, id`;
    return {
      id: r.id,
      orderReference: r.reference,
      requestKey: r.key,
      amountFils: Number(r.amount),
      currency: r.currency,
      reason: r.reason,
      status: r.status,
      ownerApprovalRequired: r.required,
      requestedBy: r.by,
      requestedAt: r.at.toISOString(),
      statusChangedAt: r.changed.toISOString(),
      approvals: approvals.map((a) => ({
        kind: a.kind,
        approvedBy: a.by,
        approvedAt: a.at.toISOString(),
      })),
      executions: executions.map((e) => ({
        id: e.id,
        outcome: e.outcome,
        walletCode: e.wallet,
        outboundReference: e.reference,
        hasProof: e.proof !== null,
        executedBy: e.by,
        executedAt: e.at.toISOString(),
      })),
    };
  }

  async list(
    actor: string,
    query: RefundQuery,
  ): Promise<{ items: RefundView[]; total: number }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const status = query.status ?? null;
      const ids = await tx.$queryRaw<{ id: string; count: bigint }[]>`
        SELECT r.id, count(*) OVER () AS count
          FROM app.refund_requests r
         WHERE (${status}::text IS NULL OR r.status::text = ${status})
         ORDER BY r.requested_at DESC, r.id
         LIMIT ${query.limit} OFFSET ${query.offset}`;
      const items: RefundView[] = [];
      for (const row of ids) {
        items.push(await this.view(tx, row.id));
      }
      return { items, total: ids.length === 0 ? 0 : Number(ids[0].count) };
    });
  }

  async forOrder(
    actor: string,
    reference: string,
  ): Promise<{ items: RefundView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const ids = await tx.$queryRaw<{ id: string }[]>`
        SELECT r.id FROM app.refund_requests r JOIN app.orders o ON o.id = r.order_id
         WHERE o.reference = ${reference} ORDER BY r.requested_at, r.id`;
      if (ids.length === 0) {
        const order = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.orders WHERE reference = ${reference}`;
        if (order.length === 0) {
          throw notFound();
        }
      }
      const items: RefundView[] = [];
      for (const row of ids) {
        items.push(await this.view(tx, row.id));
      }
      return { items };
    });
  }

  async proofFile(
    actor: string,
    id: string,
    execution: string,
  ): Promise<{ bytes: Buffer; mediaType: string }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<{ key: string | null }[]>`
        SELECT evidence_object_key AS key FROM app.refund_executions
         WHERE id = ${execution}::uuid AND request_id = ${id}::uuid`;
      if (rows.length === 0 || rows[0].key === null) {
        throw notFound();
      }
      const file = await this.evidence.read(rows[0].key);
      if (file === null) {
        throw notFound();
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'refund',
        entityId: id,
        action: 'refund.proof_view',
      });
      return file;
    });
  }

  async lateReturns(actor: string): Promise<{ items: LateReturnView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          verification: string;
          reference: string;
          amount: bigint;
          currency: string;
          wallet: string;
          transfer: string;
          credited: Date;
          created: Date;
          requested: boolean;
        }[]
      >`
        SELECT l.verification_id AS verification, o.reference, l.amount_fils AS amount,
               (SELECT currency FROM app.order_versions v WHERE v.order_id = o.id ORDER BY v.version_number DESC LIMIT 1) AS currency,
               c.wallet_code AS wallet, c.transaction_reference AS transfer,
               c.credited_at AS credited, l.created_at AS created,
               EXISTS (SELECT 1 FROM app.refund_requests r
                        WHERE r.order_id = l.order_id AND r.request_key = 'late-' || l.verification_id
                          AND r.status <> 'FAILED') AS requested
          FROM app.late_payment_returns l
          JOIN app.orders o ON o.id = l.order_id
          JOIN app.wallet_credit_verifications c ON c.id = l.verification_id
         WHERE o.payment_status <> 'REFUNDED'
         ORDER BY l.created_at, l.id
         LIMIT 100`;
      return {
        items: rows.map((r) => ({
          verificationId: r.verification,
          orderReference: r.reference,
          amountFils: Number(r.amount),
          currency: r.currency,
          walletCode: r.wallet,
          transactionReference: r.transfer,
          creditedAt: r.credited.toISOString(),
          recordedAt: r.created.toISOString(),
          returnRequested: r.requested,
        })),
      };
    });
  }

  async policies(actor: string): Promise<{ items: RefundPolicyView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        { version: number; threshold: bigint; from: Date }[]
      >`
        SELECT version, owner_approval_threshold_fils AS threshold, active_from AS "from"
          FROM app.refund_policies ORDER BY active_from DESC, version DESC LIMIT 20`;
      return {
        items: rows.map((r) => ({
          version: r.version,
          thresholdFils: Number(r.threshold),
          activeFrom: r.from.toISOString(),
        })),
      };
    });
  }

  async createPolicy(
    actor: string,
    input: RefundPolicyInput,
  ): Promise<RefundPolicyView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('app.policy'), hashtext('refund_policies'))`;
        const rows = await tx.$queryRaw<
          { id: string; version: number; from: Date }[]
        >`
          INSERT INTO app.refund_policies (version, owner_approval_threshold_fils, active_from, created_by)
          VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.refund_policies),
                  ${input.thresholdFils},
                  coalesce(${input.activeFrom}::timestamptz, clock_timestamp()), ${actor}::uuid)
          RETURNING id, version, active_from AS "from"`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'refund_policy',
          entityId: rows[0].id,
          action: 'policy.create',
          details: {
            version: rows[0].version,
            thresholdFils: input.thresholdFils,
          },
        });
        return {
          version: rows[0].version,
          thresholdFils: input.thresholdFils,
          activeFrom: rows[0].from.toISOString(),
        };
      });
    } catch (error) {
      return mapError(error);
    }
  }
}
