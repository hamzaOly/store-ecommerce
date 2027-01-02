import { createHash } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { conflict, mapError, notFound } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SYSTEM_ACTOR_ID } from '../holds/hold-release.service.js';
import { amountText } from '../money/currency.js';
import { holdState } from '../orders/order-view.js';
import {
  activeWallet,
  lockOrder,
  ONLINE_WALLET,
} from '../payments/claims.service.js';
import {
  summary,
  VerificationsService,
} from '../payments/verifications.service.js';
import { DRAIN_LIMIT_MS } from '../shutdown/http-drain.service.js';
import {
  PAYPAL_CLIENT,
  PayPalError,
  type Capture,
  type PayPalClient,
  type ProviderOrder,
} from './paypal.client.js';

type Tx = Prisma.TransactionClient;

const PAYPAL = 'PAYPAL';
const REUSE_HOURS = 2;
const STALE_SECONDS = 60;
const SWEEP_MS = 60_000;
const BATCH = 20;
const UNPAID = ['AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER'];

export const STORE_URL = Symbol('STORE_URL');

export type OnlineState = { enabled: boolean; status: string | null };
export type CaptureView = { status: string; paymentStatus: string };

type Row = {
  id: string;
  orderId: string;
  reference: string;
  status: string;
  amount: bigint;
  currency: string;
  providerId: string | null;
  approveUrl: string | null;
  fresh: boolean;
};

export function storeUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.PUBLIC_STORE_URL ?? '';
  const url = URL.parse(raw === '' ? 'http://localhost:5173' : raw);
  if (url === null || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('PUBLIC_STORE_URL must be an http or https address');
  }
  return url.origin;
}

function unavailable(): HttpException {
  return new HttpException(
    { error: 'payment_provider_unavailable' },
    HttpStatus.BAD_GATEWAY,
  );
}

@Injectable()
export class OnlinePaymentsService
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private readonly log = new Logger(OnlinePaymentsService.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private stopBy: number | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly verifications: VerificationsService,
    @Inject(PAYPAL_CLIENT) private readonly paypal: PayPalClient | null,
    @Inject(STORE_URL) private readonly store: string,
  ) {}

  onModuleInit(): void {
    if (this.paypal === null || (process.env.HOLD_SWEEP_SECONDS ?? '') === '') {
      return;
    }
    this.timer = setInterval(() => {
      if (this.running !== null) {
        return;
      }
      this.running = this.reconcile()
        .then(() => undefined)
        .catch((error: unknown) => this.warn('reconcile failed', error))
        .finally(() => {
          this.running = null;
        });
    }, SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopBy = Date.now() + DRAIN_LIMIT_MS;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.running === null || this.stopBy === null) {
      return;
    }
    const left = Math.max(0, this.stopBy - Date.now());
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, left);
    });
    await Promise.race([this.running, limit]);
    clearTimeout(timer);
  }

  private warn(what: string, error: unknown): void {
    this.log.warn(
      `${what}: ${error instanceof PayPalError ? error.message : error instanceof Error ? error.name : 'error'}`,
    );
  }

  private client(): PayPalClient {
    if (this.paypal === null) {
      throw notFound();
    }
    return this.paypal;
  }

  async state(userId: string, reference: string): Promise<OnlineState> {
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const id = await this.owned(tx, userId, reference);
      return {
        enabled: this.paypal !== null,
        status: (await this.live(tx, id))?.status ?? null,
      };
    });
  }

  async start(
    userId: string,
    reference: string,
  ): Promise<{ approveUrl: string }> {
    const client = this.client();
    const row = await this.open(userId, reference);
    if (row.approveUrl !== null) {
      return { approveUrl: row.approveUrl };
    }
    const back = `${this.store}/orders/${reference}`;
    let made: { id: string; approveUrl: string };
    try {
      made = await client.create({
        requestId: row.id,
        reference,
        invoiceId: `${reference}-${row.id}`,
        value: amountText(Number(row.amount), row.currency),
        returnUrl: `${back}?paypal=return`,
        cancelUrl: `${back}?paypal=cancel`,
      });
    } catch (error) {
      this.warn('create failed', error);
      throw unavailable();
    }
    await runAsActor(
      this.prisma.client,
      userId,
      (tx) =>
        tx.$executeRaw`
        UPDATE app.online_payments SET provider_order_id = ${made.id}, approve_url = ${made.approveUrl}, updated_at = now()
         WHERE id = ${row.id}::uuid AND status = 'CREATED'`,
    );
    return { approveUrl: made.approveUrl };
  }

  private async open(userId: string, reference: string): Promise<Row> {
    try {
      return await runAsActor(this.prisma.client, userId, async (tx) => {
        await this.owned(tx, userId, reference);
        const order = await lockOrder(tx, reference);
        await this.payable(tx, order);
        const existing = await this.live(tx, order.id);
        if (existing !== null) {
          if (existing.status !== 'CREATED') {
            throw conflict('payment_in_progress');
          }
          if (existing.fresh && Number(existing.amount) === order.total) {
            return existing;
          }
          await this.settle(tx, existing.id, 'EXPIRED', 'replaced');
        }
        await tx.$executeRaw`
          INSERT INTO app.online_payments (order_id, provider, amount_minor, currency, created_by, updated_at)
          VALUES (${order.id}::uuid, ${PAYPAL}, ${order.total}, ${order.currency}, ${userId}::uuid, now())`;
        await recordAudit(tx, {
          actorId: userId,
          entityType: 'order',
          entityId: order.id,
          action: 'payment.online_start',
          details: { provider: PAYPAL, amountFils: order.total },
        });
        return (await this.live(tx, order.id)) as Row;
      });
    } catch (error) {
      return mapError(error);
    }
  }

  private async payable(
    tx: Tx,
    order: { id: string; status: string; payment: string; currency: string },
  ): Promise<void> {
    if (order.currency !== 'USD') {
      throw conflict('currency_not_supported');
    }
    if (order.status !== 'OPEN') {
      throw conflict('order_closed');
    }
    if (!UNPAID.includes(order.payment)) {
      throw conflict('payment_state');
    }
    if ((await holdState(tx, order.id)).holds === 'RELEASED') {
      throw conflict('hold_released');
    }
  }

  async capture(userId: string, reference: string): Promise<CaptureView> {
    const client = this.client();
    const row = await this.claim(userId, reference);
    if (row.providerId === null) {
      throw conflict('not_approved');
    }
    if (row.status !== 'COMPLETED') {
      const providerId = row.providerId;
      try {
        if (row.status === 'CAPTURING') {
          const result = await client.capture(providerId, `${row.id}-capture`);
          if (result.kind === 'refused') {
            await this.system(
              (tx) =>
                tx.$executeRaw`
                UPDATE app.online_payments SET status = 'CREATED', updated_at = now()
                 WHERE id = ${row.id}::uuid AND status = 'CAPTURING'`,
            );
            throw conflict(
              result.issue === 'ORDER_NOT_APPROVED'
                ? 'not_approved'
                : 'payment_declined',
            );
          }
          await this.apply(row.id, result.order);
        } else {
          await this.apply(row.id, await client.get(providerId));
        }
      } catch (error) {
        if (error instanceof PayPalError) {
          this.warn('capture unresolved', error);
          throw unavailable();
        }
        throw error;
      }
    }
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const id = await this.owned(tx, userId, reference);
      const rows = await tx.$queryRaw<{ status: string }[]>`
        SELECT status::text AS status FROM app.online_payments WHERE id = ${row.id}::uuid`;
      return {
        status: rows[0].status,
        paymentStatus: (await summary(tx, id)).paymentStatus,
      };
    });
  }

  private async claim(userId: string, reference: string): Promise<Row> {
    const result = await runAsActor(
      this.prisma.client,
      userId,
      async (tx): Promise<Row | null> => {
        await this.owned(tx, userId, reference);
        const order = await lockOrder(tx, reference);
        const row = await this.live(tx, order.id);
        if (row === null) {
          throw conflict('not_started');
        }
        if (row.status !== 'CREATED') {
          return row;
        }
        await this.payable(tx, order);
        if (Number(row.amount) !== order.total) {
          await this.settle(tx, row.id, 'EXPIRED', 'amount_changed');
          return null;
        }
        if (row.providerId === null) {
          return row;
        }
        await tx.$executeRaw`
          UPDATE app.online_payments SET status = 'CAPTURING', updated_at = now() WHERE id = ${row.id}::uuid`;
        return { ...row, status: 'CAPTURING' };
      },
    );
    if (result === null) {
      throw conflict('amount_changed');
    }
    return result;
  }

  async reconcile(staleSeconds = STALE_SECONDS): Promise<number> {
    const client = this.client();
    const rows = await this.system(
      (tx) =>
        tx.$queryRaw<{ id: string; providerId: string }[]>`
        SELECT id, provider_order_id AS "providerId" FROM app.online_payments
         WHERE status IN ('CAPTURING', 'PENDING') AND provider_order_id IS NOT NULL
           AND updated_at <= clock_timestamp() - make_interval(secs => ${staleSeconds}::int)
         ORDER BY updated_at LIMIT ${BATCH}`,
    );
    for (const row of rows) {
      if (this.stopBy !== null) {
        break;
      }
      try {
        await this.apply(row.id, await client.get(row.providerId));
      } catch (error) {
        this.warn('reconcile skipped a payment', error);
      }
    }
    return rows.length;
  }

  private async apply(id: string, found: ProviderOrder): Promise<void> {
    await this.system(async (tx) => {
      const ref = await tx.$queryRaw<{ reference: string }[]>`
        SELECT o.reference FROM app.online_payments p JOIN app.orders o ON o.id = p.order_id
         WHERE p.id = ${id}::uuid`;
      const order = await lockOrder(tx, ref[0].reference);
      const row = await this.live(tx, order.id);
      if (
        row === null ||
        row.id !== id ||
        !['CAPTURING', 'PENDING'].includes(row.status)
      ) {
        return;
      }
      const { capture } = found;
      if (capture === null) {
        await tx.$executeRaw`
          UPDATE app.online_payments
             SET status = CASE WHEN status = 'CAPTURING' THEN 'CREATED'::app.online_payment_status ELSE status END,
                 updated_at = now()
           WHERE id = ${id}::uuid`;
        return;
      }
      if (capture.status === 'DECLINED' || capture.status === 'FAILED') {
        await this.settle(tx, id, 'FAILED', 'declined');
        return;
      }
      if (capture.status === 'PENDING') {
        await tx.$executeRaw`
          UPDATE app.online_payments SET status = 'PENDING', capture_id = ${capture.id}, updated_at = now()
           WHERE id = ${id}::uuid`;
        return;
      }
      const reason = this.problem(row, capture, order);
      if (reason !== null) {
        await tx.$executeRaw`
          UPDATE app.online_payments SET status = 'REVIEW', capture_id = ${capture.id}, failure_reason = ${reason}, updated_at = now()
           WHERE id = ${id}::uuid`;
        await recordAudit(tx, {
          actorId: SYSTEM_ACTOR_ID,
          entityType: 'order',
          entityId: order.id,
          action: 'payment.online_review',
          details: { provider: PAYPAL, reason },
        });
        return;
      }
      await tx.$executeRaw`
        UPDATE app.online_payments SET status = 'COMPLETED', capture_id = ${capture.id}, captured_at = ${capture.at}, updated_at = now()
         WHERE id = ${id}::uuid`;
      const evidence = Buffer.from(
        JSON.stringify({ providerOrderId: row.providerId, ...capture }),
      );
      await this.verifications.credit(tx, {
        actor: SYSTEM_ACTOR_ID,
        order,
        wallet: await activeWallet(tx, ONLINE_WALLET),
        transactionReference: capture.id,
        amountFils: order.total,
        creditedAt: new Date(Math.min(capture.at.getTime(), Date.now())),
        evidence: {
          key: `paypal:${capture.id}`,
          sha256: createHash('sha256').update(evidence).digest(),
          mediaType: 'application/json',
          size: evidence.length,
        },
        claimId: null,
      });
    });
  }

  private problem(
    row: Row,
    capture: Capture,
    order: { total: number; currency: string; status: string },
  ): string | null {
    if (capture.status !== 'COMPLETED') {
      return 'unexpected_status';
    }
    if (capture.customId !== row.reference) {
      return 'reference_mismatch';
    }
    if (
      capture.currency !== row.currency ||
      order.currency !== row.currency ||
      capture.value !== amountText(Number(row.amount), row.currency) ||
      order.total !== Number(row.amount)
    ) {
      return 'amount_mismatch';
    }
    return order.status === 'CLOSED' ? 'order_closed' : null;
  }

  private system<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return runAsActor(this.prisma.client, SYSTEM_ACTOR_ID, work);
  }

  private async settle(
    tx: Tx,
    id: string,
    status: 'EXPIRED' | 'FAILED',
    reason: string,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE app.online_payments SET status = ${status}::app.online_payment_status, failure_reason = ${reason}, updated_at = now()
       WHERE id = ${id}::uuid`;
  }

  private async owned(
    tx: Tx,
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

  private async live(tx: Tx, orderId: string): Promise<Row | null> {
    const rows = await tx.$queryRaw<Row[]>`
      SELECT p.id, p.order_id AS "orderId", o.reference, p.status::text AS status, p.amount_minor AS amount,
             p.currency, p.provider_order_id AS "providerId", p.approve_url AS "approveUrl",
             p.created_at > clock_timestamp() - make_interval(hours => ${REUSE_HOURS}::int) AS fresh
        FROM app.online_payments p JOIN app.orders o ON o.id = p.order_id
       WHERE p.order_id = ${orderId}::uuid AND p.status NOT IN ('FAILED', 'EXPIRED')`;
    return rows[0] ?? null;
  }
}
