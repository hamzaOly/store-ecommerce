import { Injectable } from '@nestjs/common';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_CURRENCY, type Currency } from '../money/currency.js';

export const PAGE_SIZE = 24;
export const SORTS = ['newest', 'price_asc', 'price_desc'] as const;
export type Sort = (typeof SORTS)[number];

export type CategoryView = {
  slug: string;
  parentSlug: string | null;
  nameAr: string;
  nameEn: string;
  coverSlug: string | null;
  coverImageId: string | null;
};

export type ProductCard = {
  slug: string;
  nameAr: string;
  nameEn: string;
  priceFils: number;
  available: boolean;
  imageId: string | null;
  singleVariantId: string | null;
};

export type ProductPage = {
  currency: Currency;
  items: ProductCard[];
  page: number;
  pageSize: number;
  total: number;
};

export type VariantView = {
  id: string;
  attributes: Record<string, unknown>;
  priceFils: number;
  available: boolean;
};

export type ProductDetail = {
  currency: Currency;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: { slug: string; nameAr: string; nameEn: string };
  images: { id: string; variantId: string | null }[];
  variants: VariantView[];
};

export type ProductQuery = {
  q?: string;
  category?: string;
  sort: Sort;
  page: number;
  currency: Currency;
};

function fils(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError('price out of range');
  }
  return n;
}

export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const LIVE_CATEGORIES = Prisma.sql`
  live_categories AS (
    SELECT c.id, c.slug, c.parent_id FROM app.categories c
     WHERE c.parent_id IS NULL AND c.status = 'ACTIVE'
    UNION ALL
    SELECT c.id, c.slug, c.parent_id FROM app.categories c
      JOIN live_categories l ON c.parent_id = l.id
     WHERE c.status = 'ACTIVE'
  )`;

export const variantView = (currency: Currency) => Prisma.sql`
  variant_view AS (
    SELECT v.id, v.product_id, v.attributes, v.created_at, price.amount_fils,
           CASE v.fulfillment_mode
             WHEN 'WAREHOUSE' THEN stock.ok
             WHEN 'DROPSHIPPING' THEN offer.ok
             ELSE stock.ok OR offer.ok
           END AS available
      FROM app.product_variants v
      CROSS JOIN LATERAL (
        SELECT p.amount_fils FROM app.variant_prices p
         WHERE p.variant_id = v.id AND p.currency = ${currency} AND p.valid_from <= clock_timestamp()
         ORDER BY p.valid_from DESC LIMIT 1
      ) price
      CROSS JOIN LATERAL (
        SELECT EXISTS (
          SELECT 1 FROM app.inventory i
            JOIN app.inventory_locations l ON l.id = i.location_id
            JOIN app.warehouses w ON w.id = l.warehouse_id
           WHERE i.variant_id = v.id AND l.status = 'ACTIVE' AND w.status = 'ACTIVE'
             AND i.on_hand - i.reserved > 0
        ) AS ok
      ) stock
      CROSS JOIN LATERAL (
        SELECT EXISTS (
          SELECT 1 FROM app.supplier_offers o
           WHERE o.variant_id = v.id
             AND EXISTS (SELECT 1 FROM app.offer_eligibility(o.id) e WHERE e.eligible)
        ) AS ok
      ) offer
     WHERE v.status = 'ACTIVE'
  )`;

const ORDER: Record<Sort, Prisma.Sql> = {
  newest: Prisma.sql`ORDER BY p.created_at DESC, p.id DESC`,
  price_asc: Prisma.sql`ORDER BY min(vv.amount_fils) ASC, p.id ASC`,
  price_desc: Prisma.sql`ORDER BY min(vv.amount_fils) DESC, p.id ASC`,
};

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async categories(): Promise<CategoryView[]> {
    return runAsActor(
      this.prisma.client,
      null,
      (tx) =>
        tx.$queryRaw<CategoryView[]>`
        WITH RECURSIVE ${LIVE_CATEGORIES},
        subtree AS (
          SELECT id AS root, id FROM live_categories
          UNION ALL
          SELECT s.root, l.id FROM live_categories l JOIN subtree s ON l.parent_id = s.id
        ),
        ${variantView(DEFAULT_CURRENCY)}
        SELECT c.slug, parent.slug AS "parentSlug", c.name_ar AS "nameAr", c.name_en AS "nameEn",
               cover.slug AS "coverSlug", cover.image_id AS "coverImageId"
          FROM live_categories l
          JOIN app.categories c ON c.id = l.id
          LEFT JOIN app.categories parent ON parent.id = c.parent_id
          LEFT JOIN LATERAL (
            SELECT p.slug, img.id::text AS image_id
              FROM subtree s
              JOIN app.products p ON p.category_id = s.id
              JOIN LATERAL (
                SELECT i.id FROM app.product_images i
                 WHERE i.product_id = p.id AND i.scan_status = 'CLEAN'
                 ORDER BY i.position, i.created_at, i.id LIMIT 1
              ) img ON true
             WHERE s.root = l.id AND p.status = 'ACTIVE'
               AND EXISTS (SELECT 1 FROM variant_view vv WHERE vv.product_id = p.id)
             ORDER BY p.created_at DESC, p.id DESC LIMIT 1
          ) cover ON true
         ORDER BY c.name_en, c.slug`,
    );
  }

  async products(query: ProductQuery): Promise<ProductPage> {
    const search =
      query.q === undefined
        ? Prisma.empty
        : Prisma.sql`AND app.search_normalize(p.name_ar || ' ' || p.name_en || ' ' || p.description_ar || ' ' || p.description_en)
                       LIKE app.search_normalize(${likePattern(query.q)}) ESCAPE '\\'`;
    const scope =
      query.category === undefined
        ? Prisma.sql`SELECT id FROM live_categories`
        : Prisma.sql`
            WITH RECURSIVE tree AS (
              SELECT id FROM live_categories WHERE slug = ${query.category}
              UNION ALL
              SELECT l.id FROM live_categories l JOIN tree t ON l.parent_id = t.id
            )
            SELECT id FROM tree`;
    const rows = await runAsActor(
      this.prisma.client,
      null,
      (tx) =>
        tx.$queryRaw<
          {
            slug: string;
            name_ar: string;
            name_en: string;
            price: bigint;
            available: boolean;
            image_id: string | null;
            single_variant_id: string | null;
            total: bigint;
          }[]
        >`
        WITH RECURSIVE ${LIVE_CATEGORIES}, ${variantView(query.currency)}
        SELECT p.slug, p.name_ar, p.name_en, min(vv.amount_fils) AS price,
               bool_or(vv.available) AS available,
               (SELECT i.id FROM app.product_images i
                 WHERE i.product_id = p.id AND i.scan_status = 'CLEAN'
                 ORDER BY i.position, i.created_at, i.id LIMIT 1) AS image_id,
               CASE WHEN count(*) = 1 THEN min(vv.id::text) END AS single_variant_id,
               count(*) OVER () AS total
          FROM app.products p
          JOIN variant_view vv ON vv.product_id = p.id
         WHERE p.status = 'ACTIVE' AND p.category_id IN (${scope}) ${search}
         GROUP BY p.id
         ${ORDER[query.sort]}
         LIMIT ${PAGE_SIZE} OFFSET ${(query.page - 1) * PAGE_SIZE}`,
    );
    return {
      items: rows.map((r) => ({
        slug: r.slug,
        nameAr: r.name_ar,
        nameEn: r.name_en,
        priceFils: fils(r.price),
        available: r.available,
        imageId: r.image_id,
        singleVariantId: r.single_variant_id,
      })),
      currency: query.currency,
      page: query.page,
      pageSize: PAGE_SIZE,
      total: rows.length === 0 ? 0 : Number(rows[0].total),
    };
  }

  async product(
    slug: string,
    currency: Currency,
  ): Promise<ProductDetail | null> {
    return runAsActor(this.prisma.client, null, async (tx) => {
      const products = await tx.$queryRaw<
        {
          id: string;
          slug: string;
          name_ar: string;
          name_en: string;
          description_ar: string;
          description_en: string;
          category_slug: string;
          category_name_ar: string;
          category_name_en: string;
        }[]
      >`
        WITH RECURSIVE ${LIVE_CATEGORIES}
        SELECT p.id, p.slug, p.name_ar, p.name_en, p.description_ar, p.description_en,
               c.slug AS category_slug, c.name_ar AS category_name_ar, c.name_en AS category_name_en
          FROM app.products p
          JOIN live_categories l ON l.id = p.category_id
          JOIN app.categories c ON c.id = p.category_id
         WHERE p.slug = ${slug} AND p.status = 'ACTIVE'`;
      const product = products[0];
      if (product === undefined) {
        return null;
      }
      const variants = await tx.$queryRaw<
        {
          id: string;
          attributes: Record<string, unknown>;
          amount_fils: bigint;
          available: boolean;
        }[]
      >`
        WITH ${variantView(currency)}
        SELECT vv.id, vv.attributes, vv.amount_fils, vv.available
          FROM variant_view vv
         WHERE vv.product_id = ${product.id}::uuid
         ORDER BY vv.created_at, vv.id`;
      if (variants.length === 0) {
        return null;
      }
      const images = await tx.$queryRaw<
        { id: string; variantId: string | null }[]
      >`
        SELECT id, variant_id AS "variantId" FROM app.product_images
         WHERE product_id = ${product.id}::uuid AND scan_status = 'CLEAN'
         ORDER BY position, created_at, id`;
      return {
        currency,
        slug: product.slug,
        nameAr: product.name_ar,
        nameEn: product.name_en,
        descriptionAr: product.description_ar,
        descriptionEn: product.description_en,
        category: {
          slug: product.category_slug,
          nameAr: product.category_name_ar,
          nameEn: product.category_name_en,
        },
        images,
        variants: variants.map((v) => ({
          id: v.id,
          attributes: v.attributes,
          priceFils: fils(v.amount_fils),
          available: v.available,
        })),
      };
    });
  }
}
