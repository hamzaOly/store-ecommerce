import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_CURRENCY, type Currency } from '../money/currency.js';
import { conflict, mapError, notFound, type Rule } from './errors.js';

type Tx = Prisma.TransactionClient;
type Kind = 'price' | 'cost';

export type VersionView = {
  id: string;
  amountFils: number;
  currency: string;
  validFrom: Date;
  createdBy: string;
  createdAt: Date;
  current: boolean;
};

const RULES: Rule[] = [['version must be later', 'version_conflict']];

const TABLE: Record<Kind, { table: string; column: string }> = {
  price: { table: 'variant_prices', column: 'amount_fils' },
  cost: { table: 'product_costs', column: 'cost_fils' },
};

@Injectable()
export class PricingAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async variantExists(tx: Tx, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ one: number }[]>`
      SELECT 1 AS one FROM app.product_variants WHERE id = ${id}::uuid FOR SHARE`;
    if (rows.length === 0) {
      throw notFound();
    }
  }

  private history(
    tx: Tx,
    kind: Kind,
    variantId: string,
  ): Promise<VersionView[]> {
    const { table, column } = TABLE[kind];
    return tx.$queryRaw<VersionView[]>(
      Prisma.sql`SELECT t.id, t.${Prisma.raw(column)}::float8 AS "amountFils", t.currency,
          t.valid_from AS "validFrom", t.created_by AS "createdBy", t.created_at AS "createdAt",
          t.id = (SELECT c.id FROM app.${Prisma.raw(table)} c
                   WHERE c.variant_id = ${variantId}::uuid AND c.currency = t.currency AND c.valid_from <= clock_timestamp()
                   ORDER BY c.valid_from DESC LIMIT 1) AS current
        FROM app.${Prisma.raw(table)} t WHERE t.variant_id = ${variantId}::uuid
        ORDER BY t.valid_from DESC`,
    );
  }

  list(actor: string, kind: Kind, variantId: string) {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      await this.variantExists(tx, variantId);
      return { items: await this.history(tx, kind, variantId) };
    });
  }

  async set(
    actor: string,
    kind: Kind,
    variantId: string,
    amount: number,
    currency: Currency = DEFAULT_CURRENCY,
  ) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await this.variantExists(tx, variantId);
        const { table, column } = TABLE[kind];
        const latest = await tx.$queryRaw<{ amount: number }[]>(
          Prisma.sql`SELECT ${Prisma.raw(column)}::float8 AS amount FROM app.${Prisma.raw(table)}
            WHERE variant_id = ${variantId}::uuid AND currency = ${currency} ORDER BY valid_from DESC LIMIT 1`,
        );
        if (latest.length > 0 && latest[0].amount === amount) {
          throw conflict('unchanged');
        }
        const inserted = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`INSERT INTO app.${Prisma.raw(table)} (variant_id, ${Prisma.raw(column)}, currency, valid_from, created_by)
            VALUES (${variantId}::uuid, ${amount}, ${currency}, clock_timestamp(), ${actor}::uuid) RETURNING id`,
        );
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'variant',
          entityId: variantId,
          action: `${kind}.set`,
          details: {
            amountFils: amount,
            previousFils: latest[0]?.amount ?? null,
            currency,
          },
        });
        const rows = await this.history(tx, kind, variantId);
        return {
          version: rows.find((r) => r.id === inserted[0].id),
          previousFils: latest[0]?.amount ?? null,
        };
      });
    } catch (error) {
      return mapError(error, RULES);
    }
  }
}
