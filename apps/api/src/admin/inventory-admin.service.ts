import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { databaseCode } from '../database/db-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { conflict, mapError, notFound, type Rule } from './errors.js';
import type { MovementInput, StockQuery } from './inventory-admin.input.js';

type Tx = Prisma.TransactionClient;

export type BalanceView = {
  inventoryId: string;
  variantId: string;
  sku: string;
  locationId: string;
  locationCode: string;
  warehouseId: string;
  onHand: number;
  reserved: number;
  available: number;
  updatedAt: Date;
};

export type MovementView = {
  id: string;
  inventoryId: string;
  variantId: string;
  locationId: string;
  operationKey: string;
  reason: string;
  deltaOnHand: number;
  deltaReserved: number;
  note: string | null;
  actorId: string;
  createdAt: Date;
};

export type Mismatch = {
  inventoryId: string;
  onHand: number;
  reserved: number;
  journalOnHand: number;
  journalReserved: number;
};

const MOVEMENT = Prisma.sql`m.id, m.inventory_id AS "inventoryId", i.variant_id AS "variantId", i.location_id AS "locationId", m.operation_key AS "operationKey", m.reason::text AS reason, m.delta_on_hand AS "deltaOnHand", m.delta_reserved AS "deltaReserved", m.note, m.actor_id AS "actorId", m.created_at AS "createdAt"`;

const RULES: Rule[] = [
  ['dropshipping variant cannot hold stock', 'dropshipping_variant'],
  ['location is not active', 'location_inactive'],
  ['inventory_balance_check', 'insufficient_stock'],
];

@Injectable()
export class InventoryAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private read<T>(actor: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return runAsActor(this.prisma.client, actor, work);
  }

  private granted(actor: string, all: boolean): Prisma.Sql {
    return all
      ? Prisma.empty
      : Prisma.sql`AND i.location_id IN (SELECT location_id FROM app.user_location_grants WHERE user_id = ${actor}::uuid AND revoked_at IS NULL)`;
  }

  private filters(query: StockQuery): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (query.variantId !== undefined) {
      parts.push(Prisma.sql`AND i.variant_id = ${query.variantId}::uuid`);
    }
    if (query.locationId !== undefined) {
      parts.push(Prisma.sql`AND i.location_id = ${query.locationId}::uuid`);
    }
    if (query.inventoryId !== undefined) {
      parts.push(Prisma.sql`AND i.id = ${query.inventoryId}::uuid`);
    }
    return Prisma.join(parts, ' ');
  }

  balances(
    actor: string,
    all: boolean,
    query: StockQuery,
  ): Promise<{ items: BalanceView[]; total: number }> {
    return this.read(actor, async (tx) => {
      const where = Prisma.sql`WHERE true ${this.granted(actor, all)} ${this.filters(query)}`;
      const items = await tx.$queryRaw<BalanceView[]>(
        Prisma.sql`SELECT i.id AS "inventoryId", i.variant_id AS "variantId", v.sku,
            i.location_id AS "locationId", l.code AS "locationCode", l.warehouse_id AS "warehouseId",
            i.on_hand AS "onHand", i.reserved, i.on_hand - i.reserved AS available, i.updated_at AS "updatedAt"
          FROM app.inventory i
          JOIN app.product_variants v ON v.id = i.variant_id
          JOIN app.inventory_locations l ON l.id = i.location_id
          ${where}
          ORDER BY v.sku, l.code LIMIT ${query.limit} OFFSET ${query.offset}`,
      );
      const total = await tx.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM app.inventory i ${where}`,
      );
      return { items, total: Number(total[0].n) };
    });
  }

  movements(
    actor: string,
    all: boolean,
    query: StockQuery,
  ): Promise<{ items: MovementView[]; total: number }> {
    return this.read(actor, async (tx) => {
      const where = Prisma.sql`WHERE true ${this.granted(actor, all)} ${this.filters(query)}`;
      const items = await tx.$queryRaw<MovementView[]>(
        Prisma.sql`SELECT ${MOVEMENT} FROM app.stock_movements m
          JOIN app.inventory i ON i.id = m.inventory_id
          ${where}
          ORDER BY m.created_at DESC, m.id DESC LIMIT ${query.limit} OFFSET ${query.offset}`,
      );
      const total = await tx.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM app.stock_movements m JOIN app.inventory i ON i.id = m.inventory_id ${where}`,
      );
      return { items, total: Number(total[0].n) };
    });
  }

  async reconciliation(actor: string): Promise<{ mismatches: Mismatch[] }> {
    const rows = await this.read(
      actor,
      (tx) =>
        tx.$queryRaw<
          {
            inventory_id: string;
            on_hand: number;
            reserved: number;
            journal_on_hand: bigint;
            journal_reserved: bigint;
          }[]
        >`SELECT * FROM app.inventory_reconciliation()`,
    );
    return {
      mismatches: rows.map((r) => ({
        inventoryId: r.inventory_id,
        onHand: r.on_hand,
        reserved: r.reserved,
        journalOnHand: Number(r.journal_on_hand),
        journalReserved: Number(r.journal_reserved),
      })),
    };
  }

  private async existing(tx: Tx, key: string): Promise<MovementView | null> {
    const rows = await tx.$queryRaw<MovementView[]>(
      Prisma.sql`SELECT ${MOVEMENT} FROM app.stock_movements m
        JOIN app.inventory i ON i.id = m.inventory_id WHERE m.operation_key = ${key}`,
    );
    return rows[0] ?? null;
  }

  private replay(
    actor: string,
    input: MovementInput,
    found: MovementView,
  ): { movement: MovementView; replayed: true } {
    const same =
      found.actorId === actor &&
      found.variantId === input.variantId &&
      found.locationId === input.locationId &&
      found.reason === input.reason &&
      found.deltaOnHand === input.delta &&
      (found.note ?? null) === input.note;
    if (!same) {
      throw conflict('operation_key_conflict');
    }
    return { movement: found, replayed: true };
  }

  async record(
    actor: string,
    input: MovementInput,
  ): Promise<{ movement: MovementView; replayed: boolean }> {
    const before = await this.read(actor, (tx) =>
      this.existing(tx, input.operationKey),
    );
    if (before !== null) {
      return this.replay(actor, input, before);
    }
    try {
      const movement = await runAsActor(this.prisma.client, actor, (tx) =>
        this.insert(tx, actor, input),
      );
      return { movement, replayed: false };
    } catch (error) {
      if (databaseCode(error) === '23505') {
        const raced = await this.read(actor, (tx) =>
          this.existing(tx, input.operationKey),
        );
        if (raced !== null) {
          return this.replay(actor, input, raced);
        }
      }
      return mapError(error, RULES);
    }
  }

  private async inventoryRow(
    tx: Tx,
    variantId: string,
    locationId: string,
  ): Promise<string> {
    const find = () =>
      tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM app.inventory
         WHERE variant_id = ${variantId}::uuid AND location_id = ${locationId}::uuid`;
    const found = await find();
    if (found.length > 0) {
      return found[0].id;
    }
    const made = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.inventory (variant_id, location_id)
      VALUES (${variantId}::uuid, ${locationId}::uuid)
      ON CONFLICT (variant_id, location_id) DO NOTHING
      RETURNING id`;
    return made.length > 0 ? made[0].id : (await find())[0].id;
  }

  private async insert(
    tx: Tx,
    actor: string,
    input: MovementInput,
  ): Promise<MovementView> {
    const variant = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM app.product_variants
       WHERE id = ${input.variantId}::uuid FOR SHARE`;
    const location = await tx.$queryRaw<{ one: number }[]>`
      SELECT 1 AS one FROM app.inventory_locations WHERE id = ${input.locationId}::uuid`;
    if (variant.length === 0 || location.length === 0) {
      throw notFound();
    }
    if (input.reason !== 'ADJUSTMENT' && variant[0].status !== 'ACTIVE') {
      throw conflict('variant_archived');
    }
    const inventoryId = await this.inventoryRow(
      tx,
      input.variantId,
      input.locationId,
    );
    const inserted = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, note, actor_id)
      VALUES (${inventoryId}::uuid, ${input.operationKey}, ${input.reason}::app.stock_movement_reason,
              ${input.delta}, 0, ${input.note}, ${actor}::uuid)
      RETURNING id`;
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'inventory',
      entityId: inventoryId,
      action: `stock.${input.reason.toLowerCase()}`,
      details: { deltaOnHand: input.delta },
    });
    const view = await tx.$queryRaw<MovementView[]>(
      Prisma.sql`SELECT ${MOVEMENT} FROM app.stock_movements m
        JOIN app.inventory i ON i.id = m.inventory_id WHERE m.id = ${inserted[0].id}::uuid`,
    );
    return view[0];
  }
}
