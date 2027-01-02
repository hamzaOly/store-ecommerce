import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const SECRET = '/run/secrets/pg_migrator_password';
export const DEMO_PREFIX = 'demo-';

type Item = {
  slug: string;
  ar: string;
  en: string;
  category: string;
  variants: {
    size: string;
    fils: number;
    stock: number;
    mode?: 'WAREHOUSE' | 'DROPSHIPPING';
  }[];
};

export const CATEGORIES = [
  { slug: 'mens-fashion', ar: 'ملابس رجالي', en: "Men's Fashion" },
  { slug: 'womens-fashion', ar: 'ملابس نسائي', en: "Women's Fashion" },
  { slug: 'kids-fashion', ar: 'ملابس أطفال', en: "Kids' Fashion" },
  { slug: 'shoes-bags', ar: 'أحذية وشنط', en: 'Shoes & Bags' },
  {
    slug: 'accessories-watches',
    ar: 'إكسسوارات وساعات',
    en: 'Accessories & Watches',
  },
  { slug: 'beauty-fragrance', ar: 'عطور وتجميل', en: 'Beauty & Fragrance' },
  { slug: 'home-kitchen', ar: 'البيت والمطبخ', en: 'Home & Kitchen' },
  {
    slug: 'electronics-mobile',
    ar: 'إلكترونيات وإكسسوارات الموبايل',
    en: 'Electronics & Mobile Accessories',
  },
  { slug: 'toys-baby', ar: 'ألعاب وأطفال', en: 'Toys & Baby' },
  { slug: 'sports', ar: 'رياضة', en: 'Sports' },
  { slug: 'gifts-misc', ar: 'هدايا ومتفرقات', en: 'Gifts & Misc' },
];

export const DEMO_CATEGORY = 'gifts-misc';

const BASE: Item[] = [
  {
    slug: 'demo-arabic-coffee',
    ar: 'قهوة عربية',
    en: 'Arabic coffee',
    category: DEMO_CATEGORY,
    variants: [
      { size: '250g', fils: 1250, stock: 20 },
      { size: '1kg', fils: 4500, stock: 0 },
    ],
  },
  {
    slug: 'demo-green-tea',
    ar: 'شاي أخضر',
    en: 'Green tea',
    category: DEMO_CATEGORY,
    variants: [{ size: '100g', fils: 900, stock: 0 }],
  },
  {
    slug: 'demo-saffron',
    ar: 'زعفران',
    en: 'Saffron',
    category: DEMO_CATEGORY,
    variants: [{ size: '5g', fils: 3750, stock: 0, mode: 'DROPSHIPPING' }],
  },
];

export function items(): Item[] {
  const extra: Item[] = Array.from({ length: 27 }, (_, i) => ({
    slug: `demo-date-box-${i + 1}`,
    ar: `علبة تمر ${i + 1}`,
    en: `Date box ${i + 1}`,
    category: DEMO_CATEGORY,
    variants: [{ size: `${(i % 3) + 1}kg`, fils: 1500 + i * 125, stock: 5 }],
  }));
  return [...BASE, ...extra];
}

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[],
): Promise<string> {
  return (await client.query<{ id: string }>(sql, params)).rows[0].id;
}

export async function seedSyntheticCatalog(
  client: pg.Client,
): Promise<{ created: boolean; products: number }> {
  const existing = await client.query(
    'SELECT 1 FROM app.products WHERE slug LIKE $1 LIMIT 1',
    [`${DEMO_PREFIX}%`],
  );
  if ((existing.rowCount ?? 0) > 0) {
    return { created: false, products: 0 };
  }
  await client.query('BEGIN');
  try {
    const actor = await one(
      client,
      `INSERT INTO app.users (kind, locale, contact_name, updated_at) VALUES ('STAFF', 'en', 'demo seed', now()) RETURNING id`,
      [],
    );
    const categories = new Map<string, string>();
    for (const c of CATEGORIES) {
      await client.query(
        `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (slug) DO NOTHING`,
        [c.slug, c.ar, c.en],
      );
      categories.set(
        c.slug,
        await one(client, 'SELECT id FROM app.categories WHERE slug = $1', [
          c.slug,
        ]),
      );
    }
    await client.query(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, updated_at)
       VALUES ('DEMO-WH', 'مستودع تجريبي', 'Demo warehouse', 'synthetic', '+962790000000', 'demo@example.test', now())
       ON CONFLICT (code) DO NOTHING`,
    );
    const warehouse = await one(
      client,
      `SELECT id FROM app.warehouses WHERE code = 'DEMO-WH'`,
      [],
    );
    await client.query(
      `UPDATE app.warehouses SET status = 'ACTIVE' WHERE id = $1`,
      [warehouse],
    );
    await client.query(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1')
       ON CONFLICT (warehouse_id, code) DO NOTHING`,
      [warehouse],
    );
    const location = await one(
      client,
      `SELECT id FROM app.inventory_locations WHERE warehouse_id = $1 AND code = 'A1'`,
      [warehouse],
    );
    await client.query(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ('DEMO-SUP', 'مورد تجريبي', 'Demo supplier', 'ACTIVE', now())
       ON CONFLICT (code) DO NOTHING`,
    );
    const supplier = await one(
      client,
      `SELECT id FROM app.suppliers WHERE code = 'DEMO-SUP'`,
      [],
    );
    const list = items();
    for (const item of list) {
      const product = await one(
        client,
        `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
        [
          categories.get(item.category),
          item.slug,
          item.ar,
          item.en,
          `وصف ${item.ar} للتجربة.`,
          `Synthetic description of ${item.en}.`,
        ],
      );
      for (const v of item.variants) {
        const mode = v.mode ?? 'WAREHOUSE';
        const variant = await one(
          client,
          `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at)
           VALUES ($1, $2, $3::app.fulfillment_mode, $4, now()) RETURNING id`,
          [
            product,
            `${item.slug}-${v.size}`.toUpperCase(),
            mode,
            JSON.stringify({ size: v.size }),
          ],
        );
        await client.query(
          `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by)
           VALUES ($1, $2, 'JOD', now() - interval '1 day', $4),
                  ($1, $3, 'USD', now() - interval '1 day', $4)`,
          [variant, v.fils, Math.round((v.fils * 100) / 709), actor],
        );
        if (mode === 'DROPSHIPPING') {
          await client.query(
            `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at)
             VALUES ($1, $2, $3, 7, true, now())`,
            [supplier, variant, `EXT-${item.slug}`],
          );
        } else {
          const inventory = await one(
            client,
            'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
            [variant, location],
          );
          if (v.stock > 0) {
            await client.query(
              `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id)
               VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
              [inventory, `demo-${item.slug}-${v.size}`, v.stock, actor],
            );
          }
        }
      }
    }
    await client.query('COMMIT');
    return { created: true, products: list.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main(): Promise<void> {
  if (process.argv[2] !== '--synthetic') {
    throw new Error('pass --synthetic to confirm synthetic demo data');
  }
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    const result = await seedSyntheticCatalog(client);
    console.log(
      result.created
        ? `seeded ${result.products} demo products`
        : 'demo products already present; nothing changed',
    );
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(`FAIL: ${(error as Error).message}`);
    process.exitCode = 1;
  });
}
