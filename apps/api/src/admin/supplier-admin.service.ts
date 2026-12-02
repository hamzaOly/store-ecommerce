import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { conflict, mapError, notFound, type Rule } from './errors.js';
import type {
  ObservationInput,
  OfferCreate,
  OfferPatch,
  OfferQuery,
  SupplierCreate,
  SupplierPatch,
} from './supplier-admin.input.js';

type Tx = Prisma.TransactionClient;

export type SupplierView = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  contactPhone: string | null;
  contactEmail: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: Date;
  updatedAt: Date;
};

export type OfferView = {
  id: string;
  supplierId: string;
  variantId: string;
  externalSku: string;
  leadTimeDays: number;
  minQuantity: number;
  maxQuantity: number | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ObservationView = {
  id: string;
  offerId: string;
  status: string;
  quantity: number | null;
  observedAt: Date;
  validUntil: Date;
  operationKey: string;
  sourceNote: string | null;
  createdBy: string;
  createdAt: Date;
};

const SUPPLIER = Prisma.sql`id, code, name_ar AS "nameAr", name_en AS "nameEn", contact_phone AS "contactPhone", contact_email AS "contactEmail", status::text AS status, created_at AS "createdAt", updated_at AS "updatedAt"`;
const OFFER = Prisma.sql`id, supplier_id AS "supplierId", variant_id AS "variantId", external_sku AS "externalSku", lead_time_days AS "leadTimeDays", min_quantity AS "minQuantity", max_quantity AS "maxQuantity", active, created_at AS "createdAt", updated_at AS "updatedAt"`;
const OBSERVATION = Prisma.sql`id, offer_id AS "offerId", status::text AS status, quantity, observed_at AS "observedAt", valid_until AS "validUntil", operation_key AS "operationKey", source_note AS "sourceNote", created_by AS "createdBy", created_at AS "createdAt"`;

const RULES: Rule[] = [
  ['warehouse variant cannot have an active supplier offer', 'mode_conflict'],
  ['observation is in the future', 'observation_future'],
  ['observation already expired', 'observation_expired'],
  ['observation must be later', 'observation_out_of_order'],
  ['version must be later', 'version_conflict'],
];

@Injectable()
export class SupplierAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async write<T>(
    actor: string,
    work: (tx: Tx) => Promise<T>,
    duplicate = 'duplicate',
  ): Promise<T> {
    try {
      return await runAsActor(this.prisma.client, actor, work);
    } catch (error) {
      if (databaseCode(error) === '23505') {
        throw conflict(duplicate);
      }
      return mapError(error, RULES);
    }
  }

  private read<T>(actor: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return runAsActor(this.prisma.client, actor, work);
  }

  private async stale(
    tx: Tx,
    table: 'suppliers' | 'supplier_offers',
    id: string,
  ) {
    const rows = await tx.$queryRaw<{ one: number }[]>(
      Prisma.sql`SELECT 1 AS one FROM ${Prisma.raw(`app.${table}`)} WHERE id = ${id}::uuid`,
    );
    return rows.length === 0 ? notFound() : conflict('stale');
  }

  listSuppliers(actor: string) {
    return this.read(actor, async (tx) => ({
      items: await tx.$queryRaw<SupplierView[]>(
        Prisma.sql`SELECT ${SUPPLIER} FROM app.suppliers ORDER BY code`,
      ),
    }));
  }

  createSupplier(actor: string, input: SupplierCreate) {
    return this.write(
      actor,
      async (tx) => {
        const rows = await tx.$queryRaw<SupplierView[]>(
          Prisma.sql`INSERT INTO app.suppliers (code, name_ar, name_en, contact_phone, contact_email, updated_at)
            VALUES (${input.code}, ${input.nameAr}, ${input.nameEn}, ${input.contactPhone ?? null}, ${input.contactEmail ?? null}, now())
            RETURNING ${SUPPLIER}`,
        );
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'supplier',
          entityId: rows[0].id,
          action: 'create',
          details: { code: input.code },
        });
        return rows[0];
      },
      'code_taken',
    );
  }

  patchSupplier(actor: string, id: string, patch: SupplierPatch) {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      const columns: [string, string, unknown][] = [
        ['name_ar', 'nameAr', patch.nameAr],
        ['name_en', 'nameEn', patch.nameEn],
        ['contact_phone', 'contactPhone', patch.contactPhone],
        ['contact_email', 'contactEmail', patch.contactEmail],
      ];
      for (const [column, key, value] of columns) {
        if (value !== undefined) {
          sets.push(Prisma.sql`${Prisma.raw(column)} = ${value}`);
          changed.push(key);
        }
      }
      if (patch.status !== undefined) {
        sets.push(Prisma.sql`status = ${patch.status}::app.operational_status`);
        changed.push('status');
      }
      const rows = await tx.$queryRaw<SupplierView[]>(
        Prisma.sql`UPDATE app.suppliers SET ${Prisma.join([...sets, Prisma.sql`updated_at = now()`], ', ')}
          WHERE id = ${id}::uuid AND updated_at = ${patch.expectedUpdatedAt}::timestamptz
          RETURNING ${SUPPLIER}`,
      );
      if (rows.length === 0) {
        throw await this.stale(tx, 'suppliers', id);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'supplier',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return rows[0];
    });
  }

  listOffers(actor: string, query: OfferQuery) {
    return this.read(actor, async (tx) => {
      const where: Prisma.Sql[] = [];
      if (query.variantId !== undefined) {
        where.push(Prisma.sql`variant_id = ${query.variantId}::uuid`);
      }
      if (query.supplierId !== undefined) {
        where.push(Prisma.sql`supplier_id = ${query.supplierId}::uuid`);
      }
      const clause =
        where.length === 0
          ? Prisma.empty
          : Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}`;
      const items = await tx.$queryRaw<OfferView[]>(
        Prisma.sql`SELECT ${OFFER} FROM app.supplier_offers ${clause}
          ORDER BY created_at DESC, id LIMIT ${query.limit} OFFSET ${query.offset}`,
      );
      const total = await tx.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM app.supplier_offers ${clause}`,
      );
      return { items, total: Number(total[0].n) };
    });
  }

  getOffer(actor: string, id: string, at: Date | undefined) {
    return this.read(actor, async (tx) => {
      const rows = await tx.$queryRaw<OfferView[]>(
        Prisma.sql`SELECT ${OFFER} FROM app.supplier_offers WHERE id = ${id}::uuid`,
      );
      if (rows.length === 0) {
        throw notFound();
      }
      const verdict = await tx.$queryRaw<
        { eligible: boolean; reason: string }[]
      >(
        at === undefined
          ? Prisma.sql`SELECT eligible, reason FROM app.offer_eligibility(${id}::uuid)`
          : Prisma.sql`SELECT eligible, reason FROM app.offer_eligibility(${id}::uuid, ${at}::timestamptz)`,
      );
      return { ...rows[0], eligibility: verdict[0] };
    });
  }

  createOffer(actor: string, supplierId: string, input: OfferCreate) {
    return this.write(actor, async (tx) => {
      const supplier = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.suppliers WHERE id = ${supplierId}::uuid FOR SHARE`;
      const variant = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.product_variants WHERE id = ${input.variantId}::uuid FOR SHARE`;
      if (supplier.length === 0) {
        throw notFound();
      }
      if (variant.length === 0) {
        throw conflict('reference_missing');
      }
      const rows = await tx.$queryRaw<OfferView[]>(
        Prisma.sql`INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, max_quantity, updated_at)
          VALUES (${supplierId}::uuid, ${input.variantId}::uuid, ${input.externalSku}, ${input.leadTimeDays}, ${input.minQuantity}, ${input.maxQuantity}, now())
          RETURNING ${OFFER}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'supplier_offer',
        entityId: rows[0].id,
        action: 'create',
        details: { supplierId, variantId: input.variantId },
      });
      return rows[0];
    });
  }

  patchOffer(actor: string, id: string, patch: OfferPatch) {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      const columns: [string, string, unknown][] = [
        ['lead_time_days', 'leadTimeDays', patch.leadTimeDays],
        ['min_quantity', 'minQuantity', patch.minQuantity],
        ['max_quantity', 'maxQuantity', patch.maxQuantity],
        ['active', 'active', patch.active],
      ];
      for (const [column, key, value] of columns) {
        if (value !== undefined) {
          sets.push(Prisma.sql`${Prisma.raw(column)} = ${value}`);
          changed.push(key);
        }
      }
      const rows = await tx.$queryRaw<OfferView[]>(
        Prisma.sql`UPDATE app.supplier_offers SET ${Prisma.join([...sets, Prisma.sql`updated_at = now()`], ', ')}
          WHERE id = ${id}::uuid AND updated_at = ${patch.expectedUpdatedAt}::timestamptz
          RETURNING ${OFFER}`,
      );
      if (rows.length === 0) {
        throw await this.stale(tx, 'supplier_offers', id);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'supplier_offer',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return rows[0];
    });
  }

  listObservations(actor: string, offerId: string, limit: number) {
    return this.read(actor, async (tx) => {
      const offer = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.supplier_offers WHERE id = ${offerId}::uuid`;
      if (offer.length === 0) {
        throw notFound();
      }
      return {
        items: await tx.$queryRaw<ObservationView[]>(
          Prisma.sql`SELECT ${OBSERVATION} FROM app.supplier_availability_observations
            WHERE offer_id = ${offerId}::uuid ORDER BY observed_at DESC LIMIT ${limit}`,
        ),
      };
    });
  }

  private same(
    found: ObservationView,
    actor: string,
    offerId: string,
    input: ObservationInput,
  ): boolean {
    return (
      found.createdBy === actor &&
      found.offerId === offerId &&
      found.status === input.status &&
      found.quantity === input.quantity &&
      found.observedAt.getTime() === input.observedAt.getTime() &&
      found.validUntil.getTime() === input.validUntil.getTime() &&
      found.sourceNote === input.sourceNote
    );
  }

  private findObservation(tx: Tx, key: string) {
    return tx.$queryRaw<ObservationView[]>(
      Prisma.sql`SELECT ${OBSERVATION} FROM app.supplier_availability_observations WHERE operation_key = ${key}`,
    );
  }

  async observe(
    actor: string,
    offerId: string,
    input: ObservationInput,
  ): Promise<{ observation: ObservationView; replayed: boolean }> {
    const before = await this.read(actor, (tx) =>
      this.findObservation(tx, input.operationKey),
    );
    const replay = (found: ObservationView) => {
      if (!this.same(found, actor, offerId, input)) {
        throw conflict('operation_key_conflict');
      }
      return { observation: found, replayed: true };
    };
    if (before.length > 0) {
      return replay(before[0]);
    }
    try {
      const observation = await runAsActor(
        this.prisma.client,
        actor,
        async (tx) => {
          const offer = await tx.$queryRaw<{ one: number }[]>`
          SELECT 1 AS one FROM app.supplier_offers WHERE id = ${offerId}::uuid FOR NO KEY UPDATE`;
          if (offer.length === 0) {
            throw notFound();
          }
          const rows = await tx.$queryRaw<ObservationView[]>(
            Prisma.sql`INSERT INTO app.supplier_availability_observations
              (offer_id, status, quantity, observed_at, valid_until, operation_key, source_note, created_by)
            VALUES (${offerId}::uuid, ${input.status}::app.availability_result, ${input.quantity},
                    ${input.observedAt}::timestamptz, ${input.validUntil}::timestamptz,
                    ${input.operationKey}, ${input.sourceNote}, ${actor}::uuid)
            RETURNING ${OBSERVATION}`,
          );
          await recordAudit(tx, {
            actorId: actor,
            entityType: 'supplier_offer',
            entityId: offerId,
            action: 'availability.observe',
            details: { status: input.status },
          });
          return rows[0];
        },
      );
      return { observation, replayed: false };
    } catch (error) {
      if (databaseCode(error) === '23505') {
        const raced = await this.read(actor, (tx) =>
          this.findObservation(tx, input.operationKey),
        );
        if (raced.length > 0) {
          return replay(raced[0]);
        }
      }
      return mapError(error, RULES);
    }
  }

  listCosts(actor: string, offerId: string) {
    return this.read(actor, async (tx) => {
      const offer = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.supplier_offers WHERE id = ${offerId}::uuid`;
      if (offer.length === 0) {
        throw notFound();
      }
      return {
        items: await tx.$queryRaw<
          {
            id: string;
            costFils: number;
            validFrom: Date;
            validUntil: Date | null;
            createdBy: string;
          }[]
        >`SELECT id, cost_fils::float8 AS "costFils", valid_from AS "validFrom", valid_until AS "validUntil", created_by AS "createdBy"
            FROM app.supplier_offer_costs WHERE offer_id = ${offerId}::uuid ORDER BY valid_from DESC`,
      };
    });
  }

  setCost(actor: string, offerId: string, costFils: number, validUntil: Date) {
    return this.write(actor, async (tx) => {
      const offer = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.supplier_offers WHERE id = ${offerId}::uuid FOR SHARE`;
      if (offer.length === 0) {
        throw notFound();
      }
      const now = await tx.$queryRaw<
        { at: Date }[]
      >`SELECT clock_timestamp() AS at`;
      if (validUntil.getTime() <= now[0].at.getTime()) {
        throw conflict('cost_expired');
      }
      const rows = await tx.$queryRaw<
        { id: string; costFils: number; validFrom: Date; validUntil: Date }[]
      >`INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by)
          VALUES (${offerId}::uuid, ${costFils}, 'KWD', clock_timestamp(), ${validUntil}::timestamptz, ${actor}::uuid)
          RETURNING id, cost_fils::float8 AS "costFils", valid_from AS "validFrom", valid_until AS "validUntil"`;
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'supplier_offer',
        entityId: offerId,
        action: 'cost.set',
        details: { costFils },
      });
      return rows[0];
    });
  }
}
