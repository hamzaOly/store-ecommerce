import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { conflict, mapError, notFound, type Rule } from './errors.js';
import type {
  OperationalStatus,
  WarehouseCreate,
  WarehousePatch,
} from './warehouse-admin.input.js';

type Tx = Prisma.TransactionClient;

export type WarehouseView = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  addressText: string | null;
  latitude: number | null;
  longitude: number | null;
  contactPhone: string | null;
  contactEmail: string | null;
  status: OperationalStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type LocationView = {
  id: string;
  warehouseId: string;
  code: string;
  status: OperationalStatus;
  createdAt: Date;
};

export type GrantView = {
  id: string;
  userId: string;
  locationId: string;
  grantedBy: string;
  grantedAt: Date;
  revokedBy: string | null;
  revokedAt: Date | null;
};

const WAREHOUSE = Prisma.sql`id, code, name_ar AS "nameAr", name_en AS "nameEn", address_text AS "addressText", latitude::float8 AS latitude, longitude::float8 AS longitude, contact_phone AS "contactPhone", contact_email AS "contactEmail", status, version, created_at AS "createdAt", updated_at AS "updatedAt"`;
const LOCATION = Prisma.sql`id, warehouse_id AS "warehouseId", code, status, created_at AS "createdAt"`;
const GRANT = Prisma.sql`id, user_id AS "userId", location_id AS "locationId", granted_by AS "grantedBy", granted_at AS "grantedAt", revoked_by AS "revokedBy", revoked_at AS "revokedAt"`;

const RULES: Rule[] = [
  ['warehouses_active_readiness_check', 'not_ready'],
  ['warehouse still holds stock', 'holds_stock'],
  ['location still holds stock', 'holds_stock'],
  ['no_self_grant', 'self_grant'],
];

@Injectable()
export class WarehouseAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async write<T>(
    actor: string,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    try {
      return await runAsActor(this.prisma.client, actor, work);
    } catch (error) {
      if (databaseCode(error) === '23505') {
        throw conflict('code_taken');
      }
      return mapError(error, RULES);
    }
  }

  private read<T>(actor: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return runAsActor(this.prisma.client, actor, work);
  }

  private granted(actor: string, all: boolean): Prisma.Sql {
    return all
      ? Prisma.empty
      : Prisma.sql`AND l.id IN (SELECT location_id FROM app.user_location_grants WHERE user_id = ${actor}::uuid AND revoked_at IS NULL)`;
  }

  private async withLocations(
    tx: Tx,
    actor: string,
    all: boolean,
    warehouses: WarehouseView[],
  ): Promise<(WarehouseView & { locations: LocationView[] })[]> {
    if (warehouses.length === 0) {
      return [];
    }
    const ids = warehouses.map((w) => w.id);
    const locations = await tx.$queryRaw<LocationView[]>(
      Prisma.sql`SELECT l.id, l.warehouse_id AS "warehouseId", l.code, l.status, l.created_at AS "createdAt"
        FROM app.inventory_locations l
        WHERE l.warehouse_id = ANY(${ids}::uuid[]) ${this.granted(actor, all)}
        ORDER BY l.code`,
    );
    return warehouses.map((w) => ({
      ...w,
      locations: locations.filter((l) => l.warehouseId === w.id),
    }));
  }

  listWarehouses(actor: string, all: boolean) {
    return this.read(actor, async (tx) => {
      const rows = await tx.$queryRaw<WarehouseView[]>(
        Prisma.sql`SELECT ${WAREHOUSE} FROM app.warehouses
          WHERE ${
            all
              ? Prisma.sql`true`
              : Prisma.sql`id IN (SELECT l.warehouse_id FROM app.inventory_locations l JOIN app.user_location_grants g ON g.location_id = l.id WHERE g.user_id = ${actor}::uuid AND g.revoked_at IS NULL)`
          }
          ORDER BY code`,
      );
      return { items: await this.withLocations(tx, actor, all, rows) };
    });
  }

  getWarehouse(actor: string, all: boolean, id: string) {
    return this.read(actor, async (tx) => {
      const rows = await tx.$queryRaw<WarehouseView[]>(
        Prisma.sql`SELECT ${WAREHOUSE} FROM app.warehouses
          WHERE id = ${id}::uuid ${
            all
              ? Prisma.empty
              : Prisma.sql`AND id IN (SELECT l.warehouse_id FROM app.inventory_locations l JOIN app.user_location_grants g ON g.location_id = l.id WHERE g.user_id = ${actor}::uuid AND g.revoked_at IS NULL)`
          }`,
      );
      if (rows.length === 0) {
        throw notFound();
      }
      return (await this.withLocations(tx, actor, all, rows))[0];
    });
  }

  createWarehouse(actor: string, input: WarehouseCreate) {
    return this.write(actor, async (tx) => {
      const rows = await tx.$queryRaw<WarehouseView[]>(
        Prisma.sql`INSERT INTO app.warehouses (code, name_ar, name_en, address_text, latitude, longitude, contact_phone, contact_email, updated_at)
          VALUES (${input.code}, ${input.nameAr}, ${input.nameEn}, ${input.addressText ?? null},
                  ${input.latitude ?? null}::numeric, ${input.longitude ?? null}::numeric,
                  ${input.contactPhone ?? null}, ${input.contactEmail ?? null}, now())
          RETURNING ${WAREHOUSE}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'warehouse',
        entityId: rows[0].id,
        action: 'create',
        details: { code: input.code },
      });
      return { ...rows[0], locations: [] as LocationView[] };
    });
  }

  patchWarehouse(actor: string, id: string, patch: WarehousePatch) {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      const columns: [string, string, unknown, string][] = [
        ['name_ar', 'nameAr', patch.nameAr, ''],
        ['name_en', 'nameEn', patch.nameEn, ''],
        ['address_text', 'addressText', patch.addressText, ''],
        ['latitude', 'latitude', patch.latitude, '::numeric'],
        ['longitude', 'longitude', patch.longitude, '::numeric'],
        ['contact_phone', 'contactPhone', patch.contactPhone, ''],
        ['contact_email', 'contactEmail', patch.contactEmail, ''],
      ];
      for (const [column, key, value, cast] of columns) {
        if (value !== undefined) {
          sets.push(
            Prisma.sql`${Prisma.raw(column)} = ${value}${Prisma.raw(cast)}`,
          );
          changed.push(key);
        }
      }
      if (patch.status !== undefined) {
        sets.push(Prisma.sql`status = ${patch.status}::app.operational_status`);
        changed.push('status');
      }
      const rows = await tx.$queryRaw<WarehouseView[]>(
        Prisma.sql`UPDATE app.warehouses SET ${Prisma.join(
          [
            ...sets,
            Prisma.sql`version = version + 1`,
            Prisma.sql`updated_at = now()`,
          ],
          ', ',
        )}
          WHERE id = ${id}::uuid AND version = ${patch.expectedVersion}
          RETURNING ${WAREHOUSE}`,
      );
      if (rows.length === 0) {
        const exists = await tx.$queryRaw<{ one: number }[]>`
          SELECT 1 AS one FROM app.warehouses WHERE id = ${id}::uuid`;
        throw exists.length === 0 ? notFound() : conflict('stale');
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'warehouse',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return (await this.withLocations(tx, actor, true, rows))[0];
    });
  }

  createLocation(actor: string, warehouseId: string, code: string) {
    return this.write(actor, async (tx) => {
      const warehouse = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.warehouses WHERE id = ${warehouseId}::uuid FOR SHARE`;
      if (warehouse.length === 0) {
        throw notFound();
      }
      const rows = await tx.$queryRaw<LocationView[]>(
        Prisma.sql`INSERT INTO app.inventory_locations (warehouse_id, code)
          VALUES (${warehouseId}::uuid, ${code}) RETURNING ${LOCATION}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'location',
        entityId: rows[0].id,
        action: 'create',
        details: { warehouseId, code },
      });
      return rows[0];
    });
  }

  setLocationStatus(actor: string, id: string, status: OperationalStatus) {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<LocationView[]>(
        Prisma.sql`SELECT ${LOCATION} FROM app.inventory_locations WHERE id = ${id}::uuid FOR UPDATE`,
      );
      if (current.length === 0) {
        throw notFound();
      }
      if (current[0].status === status) {
        return current[0];
      }
      const rows = await tx.$queryRaw<LocationView[]>(
        Prisma.sql`UPDATE app.inventory_locations SET status = ${status}::app.operational_status
          WHERE id = ${id}::uuid RETURNING ${LOCATION}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'location',
        entityId: id,
        action: 'update',
        details: { changed: ['status'], status },
      });
      return rows[0];
    });
  }

  listGrants(actor: string, locationId: string) {
    return this.read(actor, async (tx) => {
      const location = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.inventory_locations WHERE id = ${locationId}::uuid`;
      if (location.length === 0) {
        throw notFound();
      }
      return {
        items: await tx.$queryRaw<GrantView[]>(
          Prisma.sql`SELECT ${GRANT} FROM app.user_location_grants
            WHERE location_id = ${locationId}::uuid ORDER BY granted_at, id`,
        ),
      };
    });
  }

  createGrant(actor: string, locationId: string, userId: string) {
    return this.write(actor, async (tx) => {
      const location = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.inventory_locations WHERE id = ${locationId}::uuid FOR SHARE`;
      if (location.length === 0) {
        throw notFound();
      }
      const target = await tx.$queryRaw<{ kind: string; status: string }[]>`
        SELECT kind::text AS kind, status::text AS status FROM app.users WHERE id = ${userId}::uuid`;
      if (
        target.length === 0 ||
        target[0].kind !== 'STAFF' ||
        target[0].status !== 'ACTIVE'
      ) {
        throw conflict('not_staff');
      }
      const existing = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.user_location_grants
         WHERE location_id = ${locationId}::uuid AND user_id = ${userId}::uuid AND revoked_at IS NULL`;
      if (existing.length > 0) {
        throw conflict('already_granted');
      }
      const rows = await tx.$queryRaw<GrantView[]>(
        Prisma.sql`INSERT INTO app.user_location_grants (user_id, location_id, granted_by)
          VALUES (${userId}::uuid, ${locationId}::uuid, ${actor}::uuid) RETURNING ${GRANT}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'location_grant',
        entityId: rows[0].id,
        action: 'grant',
        details: { locationId, userId },
      });
      return rows[0];
    });
  }

  revokeGrant(actor: string, grantId: string) {
    return this.write(actor, async (tx) => {
      const rows = await tx.$queryRaw<GrantView[]>(
        Prisma.sql`UPDATE app.user_location_grants SET revoked_by = ${actor}::uuid, revoked_at = now()
          WHERE id = ${grantId}::uuid AND revoked_at IS NULL RETURNING ${GRANT}`,
      );
      if (rows.length === 0) {
        const exists = await tx.$queryRaw<{ one: number }[]>`
          SELECT 1 AS one FROM app.user_location_grants WHERE id = ${grantId}::uuid`;
        throw exists.length === 0 ? notFound() : conflict('already_revoked');
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'location_grant',
        entityId: grantId,
        action: 'revoke',
        details: { locationId: rows[0].locationId, userId: rows[0].userId },
      });
      return rows[0];
    });
  }
}
