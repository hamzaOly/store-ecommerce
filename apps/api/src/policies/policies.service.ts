import { Injectable } from '@nestjs/common';
import { mapError } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { OrderPolicyInput, PaymentPolicyInput } from './policies.input.js';

type Tx = Prisma.TransactionClient;

export type OrderPolicyView = {
  version: number;
  reservationMinutes: number;
  extensionMinutes: number;
  maxExtensions: number;
  maxOpenOrdersPerUser: number;
  activeFrom: string;
};

export type PaymentPolicyView = {
  version: number;
  settlementWindowMinutes: number;
  activeFrom: string;
};

@Injectable()
export class PoliciesService {
  constructor(private readonly prisma: PrismaService) {}

  async orderPolicies(actor: string): Promise<{ items: OrderPolicyView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          version: number;
          reservation: number;
          extension: number;
          max: number;
          open: number;
          from: Date;
        }[]
      >`
        SELECT version, reservation_minutes AS reservation, extension_minutes AS extension,
               max_extensions AS max, max_open_orders_per_user AS open, active_from AS "from"
          FROM app.order_policies ORDER BY active_from DESC, version DESC LIMIT 20`;
      return {
        items: rows.map((r) => ({
          version: r.version,
          reservationMinutes: r.reservation,
          extensionMinutes: r.extension,
          maxExtensions: r.max,
          maxOpenOrdersPerUser: r.open,
          activeFrom: r.from.toISOString(),
        })),
      };
    });
  }

  async paymentPolicies(
    actor: string,
  ): Promise<{ items: PaymentPolicyView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        { version: number; window: number; from: Date }[]
      >`
        SELECT version, settlement_window_minutes AS "window", active_from AS "from"
          FROM app.payment_policies ORDER BY active_from DESC, version DESC LIMIT 20`;
      return {
        items: rows.map((r) => ({
          version: r.version,
          settlementWindowMinutes: r.window,
          activeFrom: r.from.toISOString(),
        })),
      };
    });
  }

  async createOrderPolicy(
    actor: string,
    input: OrderPolicyInput,
  ): Promise<OrderPolicyView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await this.lock(tx, 'order_policies');
        const rows = await tx.$queryRaw<
          { id: string; version: number; from: Date }[]
        >`
          INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
          VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.order_policies),
                  ${input.reservationMinutes}, ${input.extensionMinutes}, ${input.maxExtensions},
                  ${input.maxOpenOrdersPerUser}, coalesce(${input.activeFrom}::timestamptz, clock_timestamp()), ${actor}::uuid)
          RETURNING id, version, active_from AS "from"`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'order_policy',
          entityId: rows[0].id,
          action: 'policy.create',
          details: {
            version: rows[0].version,
            reservationMinutes: input.reservationMinutes,
          },
        });
        return {
          version: rows[0].version,
          reservationMinutes: input.reservationMinutes,
          extensionMinutes: input.extensionMinutes,
          maxExtensions: input.maxExtensions,
          maxOpenOrdersPerUser: input.maxOpenOrdersPerUser,
          activeFrom: rows[0].from.toISOString(),
        };
      });
    } catch (error) {
      return mapError(error);
    }
  }

  async createPaymentPolicy(
    actor: string,
    input: PaymentPolicyInput,
  ): Promise<PaymentPolicyView> {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await this.lock(tx, 'payment_policies');
        const rows = await tx.$queryRaw<
          { id: string; version: number; from: Date }[]
        >`
          INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by)
          VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.payment_policies),
                  ${input.settlementWindowMinutes},
                  coalesce(${input.activeFrom}::timestamptz, clock_timestamp()), ${actor}::uuid)
          RETURNING id, version, active_from AS "from"`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'payment_policy',
          entityId: rows[0].id,
          action: 'policy.create',
          details: {
            version: rows[0].version,
            settlementWindowMinutes: input.settlementWindowMinutes,
          },
        });
        return {
          version: rows[0].version,
          settlementWindowMinutes: input.settlementWindowMinutes,
          activeFrom: rows[0].from.toISOString(),
        };
      });
    } catch (error) {
      return mapError(error);
    }
  }

  private async lock(tx: Tx, name: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('app.policy'), hashtext(${name}))`;
  }
}
