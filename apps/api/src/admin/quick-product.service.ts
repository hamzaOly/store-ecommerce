import { ForbiddenException, Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../money/currency.js';
import { conflict, mapError, type Rule } from './errors.js';
import {
  nextFree,
  nextSku,
  skuPrefix,
  slugBase,
  type QuickProduct,
} from './quick-product.input.js';

type Tx = Prisma.TransactionClient;

export type QuickResult = {
  id: string;
  variantId: string;
  slug: string;
  sku: string;
  replayed: boolean;
};

const RULES: Rule[] = [
  ['location is not active', 'location_inactive'],
  ['lacks a grant for the location', 'no_location_grant'],
];

@Injectable()
export class QuickProductService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    actor: string,
    canStock: boolean,
    input: QuickProduct,
  ): Promise<QuickResult> {
    if (input.quantity > 0 && !canStock) {
      throw new ForbiddenException({ error: 'forbidden' });
    }
    try {
      return await runAsActor(this.prisma.client, actor, (tx) =>
        this.work(tx, actor, input),
      );
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  private async replay(
    tx: Tx,
    actor: string,
    key: string,
  ): Promise<QuickResult | null> {
    const rows = await tx.$queryRaw<QuickResult[]>`
      SELECT p.id, v.id AS "variantId", p.slug, v.sku
        FROM app.audit_logs a
        JOIN app.products p ON p.id = a.entity_id
        JOIN app.product_variants v ON v.product_id = p.id
       WHERE a.entity_type = 'product' AND a.action = 'create'
         AND a.actor_id = ${actor}::uuid AND a.details->>'requestKey' = ${key}
       ORDER BY v.created_at LIMIT 1`;
    return rows.length === 0 ? null : { ...rows[0], replayed: true };
  }

  private async work(
    tx: Tx,
    actor: string,
    input: QuickProduct,
  ): Promise<QuickResult> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('app.quick_product'))`;
    const done = await this.replay(tx, actor, input.requestKey);
    if (done !== null) {
      return done;
    }
    const category = await tx.$queryRaw<{ slug: string; status: string }[]>`
      SELECT slug, status::text AS status FROM app.categories
       WHERE id = ${input.categoryId}::uuid FOR SHARE`;
    if (category.length === 0) {
      throw conflict('reference_missing');
    }
    if (category[0].status !== 'ACTIVE') {
      throw conflict('reference_archived');
    }
    const base = slugBase(input.nameEn);
    const slugs = await tx.$queryRaw<{ slug: string }[]>`
      SELECT slug FROM app.products
       WHERE slug = ${base} OR slug ~ ${`^${base}-[0-9]+$`}`;
    const slug = nextFree(
      base,
      slugs.map((r) => r.slug),
    );
    const prefix = skuPrefix(category[0].slug);
    const skus = await tx.$queryRaw<{ sku: string }[]>`
      SELECT sku FROM app.product_variants WHERE sku ~ ${`^${prefix}-[0-9]+$`}`;
    const sku = nextSku(
      prefix,
      skus.map((r) => r.sku),
    );

    const product = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at)
      VALUES (${input.categoryId}::uuid, ${slug}, ${input.nameAr}, ${input.nameEn},
              ${input.descriptionAr}, ${input.descriptionEn}, 'DRAFT', now())
      RETURNING id`;
    const productId = product[0].id;
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'product',
      entityId: productId,
      action: 'create',
      details: { slug, requestKey: input.requestKey, quick: true },
    });

    const variant = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at)
      VALUES (${productId}::uuid, ${sku}, 'WAREHOUSE'::app.fulfillment_mode, '{}'::jsonb, now())
      RETURNING id`;
    const variantId = variant[0].id;
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'variant',
      entityId: variantId,
      action: 'create',
      details: { sku, fulfillmentMode: 'WAREHOUSE' },
    });

    const prices: [Currency, number | null][] = [
      ['JOD', input.amountFils],
      ['USD', input.amountUsdCents],
    ];
    for (const [currency, amount] of prices) {
      if (amount === null) {
        continue;
      }
      await tx.$executeRaw`
        INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by)
        VALUES (${variantId}::uuid, ${amount}, ${currency}, clock_timestamp(), ${actor}::uuid)`;
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'variant',
        entityId: variantId,
        action: 'price.set',
        details: { amountFils: amount, previousFils: null, currency },
      });
    }

    if (input.quantity > 0) {
      await this.stock(tx, actor, variantId, input.quantity);
    }
    return { id: productId, variantId, slug, sku, replayed: false };
  }

  private async stock(
    tx: Tx,
    actor: string,
    variantId: string,
    quantity: number,
  ): Promise<void> {
    const location = await tx.$queryRaw<{ id: string }[]>`
      SELECT l.id FROM app.inventory_locations l
        JOIN app.user_location_grants g ON g.location_id = l.id
        JOIN app.warehouses w ON w.id = l.warehouse_id
       WHERE g.user_id = ${actor}::uuid AND g.revoked_at IS NULL
         AND l.status = 'ACTIVE' AND w.status = 'ACTIVE'
       ORDER BY l.code LIMIT 1`;
    if (location.length === 0) {
      throw conflict('no_location_grant');
    }
    const inventory = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.inventory (variant_id, location_id)
      VALUES (${variantId}::uuid, ${location[0].id}::uuid)
      RETURNING id`;
    await tx.$executeRaw`
      INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, note, actor_id)
      VALUES (${inventory[0].id}::uuid, ${`initial-${variantId}`}, 'INITIAL'::app.stock_movement_reason,
              ${quantity}, 0, NULL, ${actor}::uuid)`;
    await recordAudit(tx, {
      actorId: actor,
      entityType: 'inventory',
      entityId: inventory[0].id,
      action: 'stock.initial',
      details: { deltaOnHand: quantity },
    });
  }
}
