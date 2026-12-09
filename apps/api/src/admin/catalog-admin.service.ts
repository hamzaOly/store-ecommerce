import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { databaseCode } from '../database/db-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type {
  Attributes,
  CategoryCreate,
  CategoryPatch,
  ProductCreate,
  ProductPatch,
  ProductQuery,
  VariantCreate,
  VariantPatch,
} from './catalog-admin.input.js';
import { conflict, mapError, notFound, type Rule } from './errors.js';

type Tx = Prisma.TransactionClient;
type State = { status: 'ACTIVE' | 'ARCHIVED' };
type ProductState = { status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED' };

export type EraseResult = { outcome: 'DELETED' | 'ARCHIVED' };

export type CategoryView = {
  id: string;
  parentId: string | null;
  slug: string;
  nameAr: string;
  nameEn: string;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
};

export type VariantView = {
  id: string;
  productId: string;
  sku: string;
  fulfillmentMode: 'WAREHOUSE' | 'DROPSHIPPING' | 'HYBRID';
  attributes: Attributes;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
};

export type ProductView = {
  id: string;
  categoryId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  createdAt: Date;
  updatedAt: Date;
};

const CATEGORY = Prisma.sql`id, parent_id AS "parentId", slug, name_ar AS "nameAr", name_en AS "nameEn", status, created_at AS "createdAt", updated_at AS "updatedAt"`;
const PRODUCT = Prisma.sql`id, category_id AS "categoryId", slug, name_ar AS "nameAr", name_en AS "nameEn", description_ar AS "descriptionAr", description_en AS "descriptionEn", status, created_at AS "createdAt", updated_at AS "updatedAt"`;
const VARIANT = Prisma.sql`id, product_id AS "productId", sku, fulfillment_mode AS "fulfillmentMode", attributes, status, created_at AS "createdAt", updated_at AS "updatedAt"`;

const RULES: Rule[] = [
  ['category cycle', 'category_cycle'],
  ['variant still', 'mode_conflict'],
];

function inUse(error: unknown): boolean {
  const code = databaseCode(error);
  return code === '23001' || code === '23503';
}

function like(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

@Injectable()
export class CatalogAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async write<T>(
    actor: string,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    try {
      return await runAsActor(this.prisma.client, actor, work);
    } catch (error) {
      return mapError(error, RULES);
    }
  }

  private read<T>(actor: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return runAsActor(this.prisma.client, actor, work);
  }

  private async categoryState(tx: Tx, id: string): Promise<State | null> {
    const rows = await tx.$queryRaw<State[]>`
      SELECT status FROM app.categories WHERE id = ${id}::uuid FOR SHARE`;
    return rows[0] ?? null;
  }

  private async requireNoOpenWork(tx: Tx, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ reserved: boolean; ordered: boolean }[]>`
      SELECT
        EXISTS (
          SELECT 1 FROM app.stock_reservations r
            JOIN app.inventory i ON i.id = r.inventory_id
            JOIN app.product_variants v ON v.id = i.variant_id
           WHERE v.product_id = ${id}::uuid
             AND r.status IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION')
        ) AS reserved,
        EXISTS (
          SELECT 1 FROM app.order_items oi
            JOIN app.product_variants v ON v.id = oi.variant_id
            JOIN app.order_versions ov ON ov.id = oi.version_id
            JOIN app.orders o ON o.id = ov.order_id
           WHERE v.product_id = ${id}::uuid
             AND o.status = 'OPEN'
             AND o.fulfillment_status <> 'DELIVERED'
             AND ov.version_number = (
               SELECT max(version_number) FROM app.order_versions WHERE order_id = o.id
             )
        ) AS ordered`;
    if (rows[0].reserved) {
      throw conflict('has_open_reservation');
    }
    if (rows[0].ordered) {
      throw conflict('has_open_order');
    }
  }

  private async requireActiveCategory(tx: Tx, id: string): Promise<void> {
    const state = await this.categoryState(tx, id);
    if (state === null) {
      throw conflict('reference_missing');
    }
    if (state.status !== 'ACTIVE') {
      throw conflict('reference_archived');
    }
  }

  private async staleOrMissing(
    tx: Tx,
    table: 'categories' | 'products' | 'product_variants',
    id: string,
  ): Promise<Error> {
    const rows = await tx.$queryRaw<{ one: number }[]>(
      Prisma.sql`SELECT 1 AS one FROM ${Prisma.raw(`app.${table}`)} WHERE id = ${id}::uuid`,
    );
    return rows.length === 0 ? notFound() : conflict('stale');
  }

  listCategories(actor: string): Promise<{ items: CategoryView[] }> {
    return this.read(actor, async (tx) => ({
      items: await tx.$queryRaw<CategoryView[]>(
        Prisma.sql`SELECT ${CATEGORY} FROM app.categories ORDER BY slug`,
      ),
    }));
  }

  createCategory(actor: string, input: CategoryCreate): Promise<CategoryView> {
    return this.write(actor, async (tx) => {
      if (input.parentId !== null) {
        await this.requireActiveCategory(tx, input.parentId);
      }
      const rows = await tx.$queryRaw<CategoryView[]>(
        Prisma.sql`INSERT INTO app.categories (parent_id, slug, name_ar, name_en, updated_at)
          VALUES (${input.parentId}::uuid, ${input.slug}, ${input.nameAr}, ${input.nameEn}, now())
          RETURNING ${CATEGORY}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'category',
        entityId: rows[0].id,
        action: 'create',
        details: { slug: input.slug },
      });
      return rows[0];
    });
  }

  patchCategory(
    actor: string,
    id: string,
    patch: CategoryPatch,
  ): Promise<CategoryView> {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      if (patch.nameAr !== undefined) {
        sets.push(Prisma.sql`name_ar = ${patch.nameAr}`);
        changed.push('nameAr');
      }
      if (patch.nameEn !== undefined) {
        sets.push(Prisma.sql`name_en = ${patch.nameEn}`);
        changed.push('nameEn');
      }
      if (patch.parentId !== undefined) {
        if (patch.parentId !== null) {
          await this.requireActiveCategory(tx, patch.parentId);
        }
        sets.push(Prisma.sql`parent_id = ${patch.parentId}::uuid`);
        changed.push('parentId');
      }
      const rows = await tx.$queryRaw<CategoryView[]>(
        Prisma.sql`UPDATE app.categories SET ${Prisma.join([...sets, Prisma.sql`updated_at = now()`], ', ')}
          WHERE id = ${id}::uuid AND updated_at = ${patch.expectedUpdatedAt}::timestamptz
          RETURNING ${CATEGORY}`,
      );
      if (rows.length === 0) {
        throw await this.staleOrMissing(tx, 'categories', id);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'category',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return rows[0];
    });
  }

  setCategoryStatus(
    actor: string,
    id: string,
    status: 'ACTIVE' | 'ARCHIVED',
  ): Promise<CategoryView> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<(CategoryView & { busy: boolean })[]>(
        Prisma.sql`SELECT ${CATEGORY},
            (EXISTS (SELECT 1 FROM app.categories c WHERE c.parent_id = categories.id AND c.status = 'ACTIVE')
             OR EXISTS (SELECT 1 FROM app.products p WHERE p.category_id = categories.id AND p.status <> 'ARCHIVED')) AS busy
          FROM app.categories WHERE id = ${id}::uuid FOR UPDATE`,
      );
      const row = current[0];
      if (row === undefined) {
        throw notFound();
      }
      if (row.status === status) {
        return row;
      }
      if (status === 'ARCHIVED' && row.busy) {
        throw conflict('has_active_children');
      }
      if (status === 'ACTIVE' && row.parentId !== null) {
        await this.requireActiveCategory(tx, row.parentId);
      }
      const rows = await tx.$queryRaw<CategoryView[]>(
        Prisma.sql`UPDATE app.categories SET status = ${status}::app.catalog_status, updated_at = now()
          WHERE id = ${id}::uuid RETURNING ${CATEGORY}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'category',
        entityId: id,
        action: status === 'ARCHIVED' ? 'archive' : 'restore',
      });
      return rows[0];
    });
  }

  listProducts(
    actor: string,
    query: ProductQuery,
  ): Promise<{ items: ProductView[]; total: number }> {
    return this.read(actor, async (tx) => {
      const where: Prisma.Sql[] = [];
      if (query.status !== undefined) {
        where.push(Prisma.sql`status = ${query.status}::app.catalog_status`);
      }
      if (query.categoryId !== undefined) {
        where.push(Prisma.sql`category_id = ${query.categoryId}::uuid`);
      }
      if (query.q !== undefined) {
        const pattern = like(query.q);
        where.push(
          Prisma.sql`(slug ILIKE ${pattern} OR name_en ILIKE ${pattern} OR name_ar ILIKE ${pattern})`,
        );
      }
      const clause =
        where.length === 0
          ? Prisma.empty
          : Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}`;
      const items = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`SELECT ${PRODUCT} FROM app.products ${clause}
          ORDER BY slug LIMIT ${query.limit} OFFSET ${query.offset}`,
      );
      const total = await tx.$queryRaw<{ n: bigint }[]>(
        Prisma.sql`SELECT count(*) AS n FROM app.products ${clause}`,
      );
      return { items, total: Number(total[0].n) };
    });
  }

  getProduct(
    actor: string,
    id: string,
  ): Promise<ProductView & { variants: VariantView[] }> {
    return this.read(actor, async (tx) => {
      const rows = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`SELECT ${PRODUCT} FROM app.products WHERE id = ${id}::uuid`,
      );
      if (rows.length === 0) {
        throw notFound();
      }
      const variants = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`SELECT ${VARIANT} FROM app.product_variants WHERE product_id = ${id}::uuid ORDER BY sku`,
      );
      return { ...rows[0], variants };
    });
  }

  createProduct(actor: string, input: ProductCreate): Promise<ProductView> {
    return this.write(actor, async (tx) => {
      await this.requireActiveCategory(tx, input.categoryId);
      const rows = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at)
          VALUES (${input.categoryId}::uuid, ${input.slug}, ${input.nameAr}, ${input.nameEn}, ${input.descriptionAr}, ${input.descriptionEn}, 'DRAFT', now())
          RETURNING ${PRODUCT}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'product',
        entityId: rows[0].id,
        action: 'create',
        details: { slug: input.slug },
      });
      return rows[0];
    });
  }

  patchProduct(
    actor: string,
    id: string,
    patch: ProductPatch,
  ): Promise<ProductView> {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      if (patch.categoryId !== undefined) {
        await this.requireActiveCategory(tx, patch.categoryId);
        sets.push(Prisma.sql`category_id = ${patch.categoryId}::uuid`);
        changed.push('categoryId');
      }
      const text: [string, keyof ProductPatch, string | undefined][] = [
        ['name_ar', 'nameAr', patch.nameAr],
        ['name_en', 'nameEn', patch.nameEn],
        ['description_ar', 'descriptionAr', patch.descriptionAr],
        ['description_en', 'descriptionEn', patch.descriptionEn],
      ];
      for (const [column, key, value] of text) {
        if (value !== undefined) {
          sets.push(Prisma.sql`${Prisma.raw(column)} = ${value}`);
          changed.push(key);
        }
      }
      const rows = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`UPDATE app.products SET ${Prisma.join([...sets, Prisma.sql`updated_at = now()`], ', ')}
          WHERE id = ${id}::uuid AND updated_at = ${patch.expectedUpdatedAt}::timestamptz
          RETURNING ${PRODUCT}`,
      );
      if (rows.length === 0) {
        throw await this.staleOrMissing(tx, 'products', id);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'product',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return rows[0];
    });
  }

  setProductStatus(
    actor: string,
    id: string,
    status: 'ACTIVE' | 'ARCHIVED',
  ): Promise<ProductView> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`SELECT ${PRODUCT} FROM app.products WHERE id = ${id}::uuid FOR UPDATE`,
      );
      const row = current[0];
      if (row === undefined) {
        throw notFound();
      }
      if (row.status === status) {
        return row;
      }
      if (status === 'ACTIVE' && row.status === 'DRAFT') {
        throw conflict('draft_product');
      }
      if (status === 'ACTIVE') {
        await this.requireActiveCategory(tx, row.categoryId);
      } else {
        await this.requireNoOpenWork(tx, id);
      }
      const rows = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`UPDATE app.products SET status = ${status}::app.catalog_status, updated_at = now()
          WHERE id = ${id}::uuid RETURNING ${PRODUCT}`,
      );
      let archived = 0;
      if (status === 'ARCHIVED') {
        archived = await tx.$executeRaw`
          UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now()
           WHERE product_id = ${id}::uuid AND status = 'ACTIVE'`;
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'product',
        entityId: id,
        action: status === 'ARCHIVED' ? 'archive' : 'restore',
        details: { variantsArchived: archived },
      });
      return rows[0];
    });
  }

  publishProduct(actor: string, id: string): Promise<ProductView> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`SELECT ${PRODUCT} FROM app.products WHERE id = ${id}::uuid FOR UPDATE`,
      );
      const row = current[0];
      if (row === undefined) {
        throw notFound();
      }
      if (row.status === 'ACTIVE') {
        return row;
      }
      if (row.status === 'ARCHIVED') {
        throw conflict('archived_product');
      }
      await this.requireActiveCategory(tx, row.categoryId);
      const ready = await tx.$queryRaw<{ items: boolean; priced: boolean }[]>`
        SELECT
          EXISTS (
            SELECT 1 FROM app.product_variants v
             WHERE v.product_id = ${id}::uuid AND v.status = 'ACTIVE'
          ) AS items,
          EXISTS (
            SELECT 1 FROM app.product_variants v
             WHERE v.product_id = ${id}::uuid AND v.status = 'ACTIVE'
               AND EXISTS (
                 SELECT 1 FROM app.variant_prices p
                  WHERE p.variant_id = v.id AND p.currency = 'KWD'
                    AND p.valid_from <= clock_timestamp())
          ) AS priced`;
      if (!ready[0].items) {
        throw conflict('no_active_item');
      }
      if (!ready[0].priced) {
        throw conflict('no_price');
      }
      const rows = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`UPDATE app.products SET status = 'ACTIVE', updated_at = now()
          WHERE id = ${id}::uuid RETURNING ${PRODUCT}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'product',
        entityId: id,
        action: 'publish',
        details: { slug: row.slug },
      });
      return rows[0];
    });
  }

  createVariant(
    actor: string,
    productId: string,
    input: VariantCreate,
  ): Promise<VariantView> {
    return this.write(actor, async (tx) => {
      const product = await tx.$queryRaw<ProductState[]>`
        SELECT status FROM app.products WHERE id = ${productId}::uuid FOR SHARE`;
      if (product.length === 0) {
        throw notFound();
      }
      if (product[0].status === 'ARCHIVED') {
        throw conflict('reference_archived');
      }
      const rows = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at)
          VALUES (${productId}::uuid, ${input.sku}, ${input.fulfillmentMode}::app.fulfillment_mode, ${JSON.stringify(input.attributes)}::jsonb, now())
          RETURNING ${VARIANT}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'variant',
        entityId: rows[0].id,
        action: 'create',
        details: { sku: input.sku, fulfillmentMode: input.fulfillmentMode },
      });
      return rows[0];
    });
  }

  patchVariant(
    actor: string,
    id: string,
    patch: VariantPatch,
  ): Promise<VariantView> {
    return this.write(actor, async (tx) => {
      const sets: Prisma.Sql[] = [];
      const changed: string[] = [];
      if (patch.fulfillmentMode !== undefined) {
        sets.push(
          Prisma.sql`fulfillment_mode = ${patch.fulfillmentMode}::app.fulfillment_mode`,
        );
        changed.push('fulfillmentMode');
      }
      if (patch.attributes !== undefined) {
        sets.push(
          Prisma.sql`attributes = ${JSON.stringify(patch.attributes)}::jsonb`,
        );
        changed.push('attributes');
      }
      const rows = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`UPDATE app.product_variants SET ${Prisma.join([...sets, Prisma.sql`updated_at = now()`], ', ')}
          WHERE id = ${id}::uuid AND updated_at = ${patch.expectedUpdatedAt}::timestamptz
          RETURNING ${VARIANT}`,
      );
      if (rows.length === 0) {
        throw await this.staleOrMissing(tx, 'product_variants', id);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'variant',
        entityId: id,
        action: 'update',
        details: { changed },
      });
      return rows[0];
    });
  }

  setVariantStatus(
    actor: string,
    id: string,
    status: 'ACTIVE' | 'ARCHIVED',
  ): Promise<VariantView> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`SELECT ${VARIANT} FROM app.product_variants WHERE id = ${id}::uuid FOR UPDATE`,
      );
      const row = current[0];
      if (row === undefined) {
        throw notFound();
      }
      if (row.status === status) {
        return row;
      }
      if (status === 'ACTIVE') {
        const product = await tx.$queryRaw<ProductState[]>`
          SELECT status FROM app.products WHERE id = ${row.productId}::uuid FOR SHARE`;
        if (product[0] === undefined || product[0].status === 'ARCHIVED') {
          throw conflict('reference_archived');
        }
      }
      const rows = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`UPDATE app.product_variants SET status = ${status}::app.catalog_status, updated_at = now()
          WHERE id = ${id}::uuid RETURNING ${VARIANT}`,
      );
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'variant',
        entityId: id,
        action: status === 'ARCHIVED' ? 'archive' : 'restore',
      });
      return rows[0];
    });
  }

  eraseProduct(actor: string, id: string): Promise<EraseResult> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<ProductView[]>(
        Prisma.sql`SELECT ${PRODUCT} FROM app.products WHERE id = ${id}::uuid FOR UPDATE`,
      );
      if (current.length === 0) {
        throw notFound();
      }
      await this.requireNoOpenWork(tx, id);
      await tx.$executeRaw`SAVEPOINT erase_try`;
      try {
        await tx.$executeRaw`DELETE FROM app.product_variants WHERE product_id = ${id}::uuid`;
        await tx.$executeRaw`DELETE FROM app.products WHERE id = ${id}::uuid`;
      } catch (error) {
        if (!inUse(error)) {
          throw error;
        }
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT erase_try`;
        const archived = await tx.$executeRaw`
          UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now()
           WHERE product_id = ${id}::uuid AND status = 'ACTIVE'`;
        await tx.$executeRaw`
          UPDATE app.products SET status = 'ARCHIVED', updated_at = now()
           WHERE id = ${id}::uuid AND status <> 'ARCHIVED'`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'product',
          entityId: id,
          action: 'archive',
          details: { variantsArchived: archived, reason: 'in_use' },
        });
        return { outcome: 'ARCHIVED' };
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'product',
        entityId: id,
        action: 'erase',
        details: { slug: current[0].slug },
      });
      return { outcome: 'DELETED' };
    });
  }

  eraseVariant(actor: string, id: string): Promise<EraseResult> {
    return this.write(actor, async (tx) => {
      const current = await tx.$queryRaw<VariantView[]>(
        Prisma.sql`SELECT ${VARIANT} FROM app.product_variants WHERE id = ${id}::uuid FOR UPDATE`,
      );
      if (current.length === 0) {
        throw notFound();
      }
      await tx.$executeRaw`SAVEPOINT erase_try`;
      try {
        await tx.$executeRaw`DELETE FROM app.product_variants WHERE id = ${id}::uuid`;
      } catch (error) {
        if (!inUse(error)) {
          throw error;
        }
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT erase_try`;
        await tx.$executeRaw`
          UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now()
           WHERE id = ${id}::uuid AND status = 'ACTIVE'`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'variant',
          entityId: id,
          action: 'archive',
          details: { reason: 'in_use' },
        });
        return { outcome: 'ARCHIVED' };
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'variant',
        entityId: id,
        action: 'erase',
        details: { sku: current[0].sku },
      });
      return { outcome: 'DELETED' };
    });
  }
}
