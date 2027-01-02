import { Injectable } from '@nestjs/common';
import { conflict, mapError, notFound } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ClaimInput } from './claims.input.js';
import { EvidenceService } from './evidence.service.js';
import { holdState } from '../orders/order-view.js';

type Tx = Prisma.TransactionClient;

export type OrderLock = {
  id: string;
  status: string;
  payment: string;
  communication: string;
  total: number;
  currency: string;
};

export type WalletRow = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  payee: Buffer;
  keyVersion: number;
};

export async function lockOrder(tx: Tx, reference: string): Promise<OrderLock> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      status: string;
      payment: string;
      communication: string;
      total: bigint;
      currency: string;
    }[]
  >`
    SELECT o.id, o.status::text AS status, o.payment_status::text AS payment,
           o.communication_status::text AS communication,
           v.products_total_fils AS total, v.currency
      FROM app.orders o
      JOIN LATERAL (
        SELECT products_total_fils, currency FROM app.order_versions
         WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1
      ) v ON true
     WHERE o.reference = ${reference} FOR UPDATE OF o`;
  if (rows.length === 0) {
    throw notFound();
  }
  return {
    id: rows[0].id,
    status: rows[0].status,
    payment: rows[0].payment,
    communication: rows[0].communication,
    total: Number(rows[0].total),
    currency: rows[0].currency,
  };
}

export async function activeWallet(tx: Tx, code: string): Promise<WalletRow> {
  const rows = await tx.$queryRaw<(WalletRow & { active: boolean })[]>`
    SELECT id, code, name_ar AS "nameAr", name_en AS "nameEn", active,
           payee_ciphertext AS payee, payee_key_version AS "keyVersion"
      FROM app.wallet_methods WHERE code = ${code} ORDER BY version DESC LIMIT 1`;
  if (rows.length === 0) {
    throw notFound();
  }
  if (!rows[0].active) {
    throw conflict('wallet_inactive');
  }
  return rows[0];
}

export const ONLINE_WALLET = 'paypal';

export async function manualWallet(tx: Tx, code: string): Promise<WalletRow> {
  if (code === ONLINE_WALLET) {
    throw conflict('wallet_online_only');
  }
  return activeWallet(tx, code);
}

export type ClaimView = {
  id: string;
  walletCode: string;
  claimedAmountFils: number | null;
  customerReference: string | null;
  hasReceipt: boolean;
  recordedAt: string;
};

export type Instructions = {
  reference: string;
  amountFils: number;
  currency: string;
  paymentStatus: string;
  holds: 'ACTIVE' | 'RELEASED' | 'NONE';
  wallet: { code: string; nameAr: string; nameEn: string; payee: string };
};

@Injectable()
export class ClaimsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
    private readonly evidence: EvidenceService,
  ) {}

  async instructions(
    actor: string,
    reference: string,
    walletCodeValue: string,
  ): Promise<Instructions> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await lockOrder(tx, reference);
        if (order.status !== 'OPEN') {
          throw conflict('order_closed');
        }
        if (order.communication !== 'MESSAGE_MANUALLY_CONFIRMED') {
          throw conflict('message_not_confirmed');
        }
        if (
          order.payment !== 'AWAITING_WALLET_INSTRUCTIONS' &&
          order.payment !== 'AWAITING_TRANSFER'
        ) {
          throw conflict('payment_state');
        }
        const wallet = await manualWallet(tx, walletCodeValue);
        let payment = order.payment;
        if (payment === 'AWAITING_WALLET_INSTRUCTIONS') {
          await tx.$executeRaw`
            UPDATE app.orders SET payment_status = 'AWAITING_TRANSFER', updated_at = now() WHERE id = ${order.id}::uuid`;
          payment = 'AWAITING_TRANSFER';
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: order.id,
          action: 'payment.instructions',
          details: { wallet: wallet.code },
        });
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'wallet_method',
          entityId: wallet.id,
          action: 'wallet.payee_view',
          details: { code: wallet.code },
        });
        return {
          reference,
          amountFils: order.total,
          currency: order.currency,
          paymentStatus: payment,
          holds: (await holdState(tx, order.id)).holds,
          wallet: {
            code: wallet.code,
            nameAr: wallet.nameAr,
            nameEn: wallet.nameEn,
            payee: this.cipher.open('wallet_methods.payee_ciphertext', {
              ciphertext: Buffer.from(wallet.payee),
              keyVersion: wallet.keyVersion,
            }),
          },
        };
      });
    } catch (error) {
      return mapError(error);
    }
  }

  async record(
    actor: string,
    reference: string,
    input: ClaimInput,
  ): Promise<ClaimView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const order = await lockOrder(tx, reference);
        if (order.status === 'CLOSED') {
          throw conflict('order_closed');
        }
        const wallet = await manualWallet(tx, input.walletCode);
        const saved =
          input.receipt === null
            ? null
            : await this.evidence.save(order.id, input.receipt);
        const rows = await tx.$queryRaw<{ id: string; at: Date }[]>`
          INSERT INTO app.transfer_claims (order_id, wallet_method_id, claimed_amount_fils, customer_reference, receipt_object_key, receipt_sha256, receipt_media_type, receipt_size_bytes, recorded_by)
          VALUES (${order.id}::uuid, ${wallet.id}::uuid, ${input.claimedAmountFils}, ${input.customerReference},
                  ${saved?.key ?? null}, ${saved === null ? null : new Uint8Array(saved.sha256)},
                  ${saved?.mediaType ?? null}, ${saved?.size ?? null}, ${actor}::uuid)
          RETURNING id, recorded_at AS at`;
        if (
          order.status === 'OPEN' &&
          (order.payment === 'AWAITING_WALLET_INSTRUCTIONS' ||
            order.payment === 'AWAITING_TRANSFER')
        ) {
          await tx.$executeRaw`
            UPDATE app.orders SET payment_status = 'CUSTOMER_CLAIMED_TRANSFER', updated_at = now() WHERE id = ${order.id}::uuid`;
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order',
          entityId: order.id,
          action: 'payment.claim',
          details: { wallet: wallet.code, receipt: saved !== null },
        });
        return {
          id: rows[0].id,
          walletCode: wallet.code,
          claimedAmountFils: input.claimedAmountFils,
          customerReference: input.customerReference,
          hasReceipt: saved !== null,
          recordedAt: rows[0].at.toISOString(),
        };
      });
    } catch (error) {
      return mapError(error);
    }
  }

  async list(
    actor: string,
    reference: string,
  ): Promise<{ items: ClaimView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const found = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.orders WHERE reference = ${reference}`;
      if (found.length === 0) {
        throw notFound();
      }
      const rows = await tx.$queryRaw<
        {
          id: string;
          code: string;
          amount: bigint | null;
          reference: string | null;
          receipt: string | null;
          at: Date;
        }[]
      >`
        SELECT c.id, w.code, c.claimed_amount_fils AS amount, c.customer_reference AS reference,
               c.receipt_object_key AS receipt, c.recorded_at AS at
          FROM app.transfer_claims c JOIN app.wallet_methods w ON w.id = c.wallet_method_id
         WHERE c.order_id = ${found[0].id}::uuid ORDER BY c.recorded_at, c.id`;
      return {
        items: rows.map((r) => ({
          id: r.id,
          walletCode: r.code,
          claimedAmountFils: r.amount === null ? null : Number(r.amount),
          customerReference: r.reference,
          hasReceipt: r.receipt !== null,
          recordedAt: r.at.toISOString(),
        })),
      };
    });
  }

  async receipt(
    actor: string,
    reference: string,
    claimId: string,
  ): Promise<{ bytes: Buffer; mediaType: string }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<{ key: string | null; order: string }[]>`
        SELECT c.receipt_object_key AS key, c.order_id AS "order"
          FROM app.transfer_claims c JOIN app.orders o ON o.id = c.order_id
         WHERE c.id = ${claimId}::uuid AND o.reference = ${reference}`;
      if (rows.length === 0 || rows[0].key === null) {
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
        action: 'claim.receipt_view',
      });
      return file;
    });
  }
}
