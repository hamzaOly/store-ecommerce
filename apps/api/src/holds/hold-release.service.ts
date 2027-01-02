import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { scrubDetails } from '../audit/mask.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';

export const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000001';
const BATCH = 500;

export type Release = {
  reservationId: string;
  orderId: string;
  reason: string;
};

@Injectable()
export class HoldReleaseService
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private readonly log = new Logger(HoldReleaseService.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    const raw = process.env.HOLD_SWEEP_SECONDS ?? '';
    const seconds = Number(raw);
    if (!/^[0-9]{1,5}$/.test(raw) || seconds < 1) {
      return;
    }
    this.timer = setInterval(() => {
      if (this.running !== null) {
        return;
      }
      this.running = this.releaseDue()
        .then(() => undefined)
        .catch((error: unknown) => {
          this.log.warn(
            `hold release failed: ${error instanceof Error ? error.name : 'error'}`,
          );
        })
        .finally(() => {
          this.running = null;
        });
    }, seconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.running;
  }

  async releaseDue(now: Date = new Date()): Promise<Release[]> {
    return runAsActor(this.prisma.client, SYSTEM_ACTOR_ID, async (tx) => {
      const due = await tx.$queryRaw<
        {
          reservationId: string;
          allocationId: string;
          orderId: string;
          reason: string;
        }[]
      >`
        SELECT r.id AS "reservationId", a.id AS "allocationId", a.order_id AS "orderId",
               CASE WHEN o.payment_status = 'UNDERPAID' THEN 'underpaid_window' ELSE 'no_message' END AS reason
          FROM app.stock_reservations r
          JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
          JOIN app.orders o ON o.id = a.order_id
         WHERE r.status IN ('ACTIVE', 'EXTENDED') AND o.status = 'OPEN'
           AND (
             (o.payment_status = 'UNDERPAID'
              AND (SELECT min(m.created_at) FROM app.payment_mismatches m
                    WHERE m.order_id = o.id AND m.kind = 'UNDERPAID')
                  + make_interval(mins => (
                      SELECT p.settlement_window_minutes FROM app.payment_policies p
                       WHERE p.active_from <= ${now}::timestamptz
                       ORDER BY p.active_from DESC, p.version DESC LIMIT 1)) <= ${now}::timestamptz)
             OR
             (o.payment_status IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER')
              AND r.expires_at <= ${now}::timestamptz
              AND NOT EXISTS (
                SELECT 1 FROM app.online_payments op
                 WHERE op.order_id = o.id AND op.status IN ('CAPTURING', 'PENDING')
                   AND op.created_at > ${now}::timestamptz - interval '1 day')
              AND NOT EXISTS (
                SELECT 1 FROM app.message_receipt_confirmations c
                 WHERE c.order_id = o.id AND c.sender_phone_matched AND c.confirmed_at <= r.expires_at))
           )
         ORDER BY r.id
         LIMIT ${BATCH}
           FOR UPDATE OF r, o SKIP LOCKED`;
      const orders = new Map<string, string>();
      for (const row of due) {
        await tx.$executeRaw`
          UPDATE app.stock_reservations SET status = 'RELEASED', updated_at = now()
           WHERE id = ${row.reservationId}::uuid AND status IN ('ACTIVE', 'EXTENDED')`;
        await tx.$executeRaw`
          UPDATE app.fulfillment_allocations SET state = 'CANCELLED', updated_at = now()
           WHERE id = ${row.allocationId}::uuid AND state = 'ACTIVE'`;
        orders.set(row.orderId, row.reason);
      }
      for (const [orderId, reason] of orders) {
        await tx.$executeRaw`
          INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
          VALUES ('SERVICE', NULL, 'order', ${orderId}::uuid, 'hold.released', 'SUCCEEDED', ${randomUUID()}::uuid,
                  ${JSON.stringify(scrubDetails({ reason }))}::jsonb)`;
      }
      return due.map((d) => ({
        reservationId: d.reservationId,
        orderId: d.orderId,
        reason: d.reason,
      }));
    });
  }
}
