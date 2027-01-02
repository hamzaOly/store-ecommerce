import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound, type Rule } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AllocationError, allocateOrder } from '../orders/allocation.js';
import { lockOrder, manualWallet } from './claims.service.js';
import { EvidenceService, type SavedEvidence } from './evidence.service.js';
import type { VerificationInput } from './verifications.input.js';

type Tx = Prisma.TransactionClient;

const RULES: Rule[] = [
  ['order does not accept credits', 'order_closed'],
  ['wallet method is not the active latest version', 'wallet_inactive'],
  ['credit time is in the future', 'credit_in_future'],
];

export type PaymentSummary = {
  paymentStatus: string;
  requiredFils: number;
  receivedFils: number;
  differenceFils: number;
  currency: string;
  handedToSales: boolean;
};

export type VerificationView = {
  id: string;
  walletCode: string;
  transactionReference: string;
  amountFils: number;
  creditedAt: string;
  verifiedAt: string;
  verifiedBy: string;
};

export type VerifyResult = {
  verification: VerificationView;
  payment: PaymentSummary;
  replayed: boolean;
};

type Existing = {
  id: string;
  orderId: string;
  amountFils: number;
};

async function closedByRefund(tx: Tx, orderId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ closed: boolean }[]>`
    SELECT app.order_closed_by_refund(${orderId}::uuid) AS closed`;
  return rows[0].closed;
}

export async function summary(
  tx: Tx,
  orderId: string,
): Promise<PaymentSummary> {
  const rows = await tx.$queryRaw<
    {
      payment: string;
      required: bigint;
      received: bigint;
      currency: string;
      handed: boolean;
    }[]
  >`
    SELECT o.payment_status::text AS payment,
           v.products_total_fils AS required, v.currency,
           coalesce((SELECT sum(amount_fils) FROM app.wallet_credit_verifications c WHERE c.order_id = o.id), 0) AS received,
           EXISTS (SELECT 1 FROM app.sales_handoffs h WHERE h.order_id = o.id) AS handed
      FROM app.orders o
      JOIN LATERAL (
        SELECT products_total_fils, currency FROM app.order_versions
         WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
      ) v ON true
     WHERE o.id = ${orderId}::uuid`;
  const required = Number(rows[0].required);
  const received = Number(rows[0].received);
  return {
    paymentStatus: rows[0].payment,
    requiredFils: required,
    receivedFils: received,
    differenceFils: received - required,
    currency: rows[0].currency,
    handedToSales: rows[0].handed,
  };
}

@Injectable()
export class VerificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly evidence: EvidenceService,
  ) {}

  async verify(
    actor: string,
    reference: string,
    input: VerificationInput,
  ): Promise<VerifyResult> {
    try {
      return await runAsActor(this.prisma.client, actor, (tx) =>
        this.run(tx, actor, reference, input),
      );
    } catch (error) {
      if (databaseCode(error) === '23505') {
        const again = await runAsActor(this.prisma.client, actor, (tx) =>
          this.replay(tx, reference, input),
        ).catch(() => null);
        if (again !== null) {
          return again;
        }
        throw conflict('reference_reused');
      }
      return mapError(error, RULES);
    }
  }

  private async existing(
    tx: Tx,
    input: VerificationInput,
  ): Promise<Existing | null> {
    const rows = await tx.$queryRaw<
      { id: string; orderId: string; amount: bigint }[]
    >`
      SELECT id, order_id AS "orderId", amount_fils AS amount
        FROM app.wallet_credit_verifications
       WHERE wallet_code = ${input.walletCode}
         AND lower(transaction_reference) = lower(${input.transactionReference})`;
    return rows.length === 0
      ? null
      : {
          id: rows[0].id,
          orderId: rows[0].orderId,
          amountFils: Number(rows[0].amount),
        };
  }

  private async replay(
    tx: Tx,
    reference: string,
    input: VerificationInput,
  ): Promise<VerifyResult | null> {
    const found = await this.existing(tx, input);
    if (found === null) {
      return null;
    }
    const order = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.orders WHERE reference = ${reference}`;
    if (order.length === 0 || order[0].id !== found.orderId) {
      throw conflict('reference_reused');
    }
    if (found.amountFils !== input.amountFils) {
      throw conflict('reference_conflict');
    }
    return {
      verification: await this.view(tx, found.id),
      payment: await summary(tx, found.orderId),
      replayed: true,
    };
  }

  private async run(
    tx: Tx,
    actor: string,
    reference: string,
    input: VerificationInput,
  ): Promise<VerifyResult> {
    const order = await lockOrder(tx, reference);
    const again = await this.replay(tx, reference, input);
    if (again !== null) {
      return again;
    }
    const late = order.status === 'CLOSED';
    if (late && !(await closedByRefund(tx, order.id))) {
      throw conflict('order_closed');
    }
    const created = await tx.$queryRaw<{ at: Date }[]>`
      SELECT created_at AS at FROM app.orders WHERE id = ${order.id}::uuid`;
    if (input.creditedAt.getTime() < created[0].at.getTime()) {
      throw conflict('credit_before_order');
    }
    const wallet = await manualWallet(tx, input.walletCode);
    if (input.claimId !== null) {
      const claim = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.transfer_claims
         WHERE id = ${input.claimId}::uuid AND order_id = ${order.id}::uuid`;
      if (claim.length === 0) {
        throw notFound();
      }
    }
    return this.credit(tx, {
      actor,
      order,
      wallet,
      transactionReference: input.transactionReference,
      amountFils: input.amountFils,
      creditedAt: input.creditedAt,
      evidence: () => this.evidence.save(order.id, input.evidence),
      claimId: input.claimId,
    });
  }

  async credit(
    tx: Tx,
    input: {
      actor: string;
      order: { id: string; status: string };
      wallet: { id: string; code: string };
      transactionReference: string;
      amountFils: number;
      creditedAt: Date;
      evidence: SavedEvidence | (() => Promise<SavedEvidence>);
      claimId: string | null;
    },
  ): Promise<VerifyResult> {
    const { actor, order, wallet } = input;
    await this.retake(tx, actor, order, input.amountFils);
    const saved =
      typeof input.evidence === 'function'
        ? await input.evidence()
        : input.evidence;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.wallet_credit_verifications (order_id, wallet_method_id, wallet_code, transaction_reference, amount_fils, credited_at, evidence_object_key, evidence_sha256, evidence_media_type, evidence_size_bytes, claim_id, verified_by)
      VALUES (${order.id}::uuid, ${wallet.id}::uuid, ${wallet.code}, ${input.transactionReference}, ${input.amountFils},
              ${input.creditedAt}::timestamptz, ${saved.key}, ${new Uint8Array(saved.sha256)}, ${saved.mediaType},
              ${saved.size}, ${input.claimId}::uuid, ${actor}::uuid)
      RETURNING id`;
    const payment = await summary(tx, order.id);
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'order',
      entityId: order.id,
      action: 'payment.verified',
      details: {
        wallet: wallet.code,
        amountFils: input.amountFils,
        status: payment.paymentStatus,
      },
    });
    if (order.status === 'CLOSED') {
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'order',
        entityId: order.id,
        action: 'payment.late_return_due',
        details: { wallet: wallet.code, amountFils: input.amountFils },
      });
    }
    return {
      verification: await this.view(tx, rows[0].id),
      payment,
      replayed: false,
    };
  }

  private async retake(
    tx: Tx,
    actor: string,
    order: { id: string; status: string },
    amount: number,
  ): Promise<void> {
    if (order.status !== 'OPEN') {
      return;
    }
    const pay = await summary(tx, order.id);
    if (pay.receivedFils + amount < pay.requiredFils) {
      return;
    }
    const live = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM app.fulfillment_allocations
       WHERE order_id = ${order.id}::uuid AND state = 'ACTIVE'`;
    if (Number(live[0].n) > 0) {
      return;
    }
    try {
      await allocateOrder(tx, order.id);
    } catch (error) {
      if (
        !(error instanceof AllocationError) ||
        (error.reason !== 'insufficient_stock' &&
          error.reason !== 'variant_unavailable')
      ) {
        throw error;
      }
      await tx.$executeRaw`
        UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = ${order.id}::uuid`;
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'order',
        entityId: order.id,
        action: 'order.cancel',
        details: { reason: 'STOCK_UNAVAILABLE' },
      });
      return;
    }
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'order',
      entityId: order.id,
      action: 'stock.retaken',
    });
  }

  private async view(tx: Tx, id: string): Promise<VerificationView> {
    const rows = await tx.$queryRaw<
      {
        id: string;
        code: string;
        reference: string;
        amount: bigint;
        credited: Date;
        verified: Date;
        by: string;
      }[]
    >`
      SELECT id, wallet_code AS code, transaction_reference AS reference, amount_fils AS amount,
             credited_at AS credited, verified_at AS verified, verified_by AS by
        FROM app.wallet_credit_verifications WHERE id = ${id}::uuid`;
    const r = rows[0];
    return {
      id: r.id,
      walletCode: r.code,
      transactionReference: r.reference,
      amountFils: Number(r.amount),
      creditedAt: r.credited.toISOString(),
      verifiedAt: r.verified.toISOString(),
      verifiedBy: r.by,
    };
  }

  async list(
    actor: string,
    reference: string,
  ): Promise<{ items: VerificationView[]; payment: PaymentSummary }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const order = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.orders WHERE reference = ${reference}`;
      if (order.length === 0) {
        throw notFound();
      }
      const ids = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.wallet_credit_verifications
         WHERE order_id = ${order[0].id}::uuid ORDER BY verified_at, id`;
      const items: VerificationView[] = [];
      for (const row of ids) {
        items.push(await this.view(tx, row.id));
      }
      return { items, payment: await summary(tx, order[0].id) };
    });
  }

  async evidenceFile(
    actor: string,
    reference: string,
    id: string,
  ): Promise<{ bytes: Buffer; mediaType: string }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<{ key: string; order: string }[]>`
        SELECT c.evidence_object_key AS key, c.order_id AS "order"
          FROM app.wallet_credit_verifications c JOIN app.orders o ON o.id = c.order_id
         WHERE c.id = ${id}::uuid AND o.reference = ${reference}`;
      if (rows.length === 0) {
        throw notFound();
      }
      const file = await this.evidence.read(rows[0].key);
      if (file === null) {
        throw notFound();
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'order',
        entityId: rows[0].order,
        action: 'payment.evidence_view',
      });
      return file;
    });
  }
}
