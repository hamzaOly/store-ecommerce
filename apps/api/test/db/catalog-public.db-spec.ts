import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

type Card = {
  slug: string;
  priceFils: number;
  available: boolean;
  singleVariantId: string | null;
};

describe('public catalog API (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const t = randomBytes(4).toString('hex');
  const ids = {
    categories: [] as string[],
    products: [] as string[],
    variants: [] as string[],
    warehouses: [] as string[],
    locations: [] as string[],
    inventory: [] as string[],
    suppliers: [] as string[],
    user: '',
  };
  let app: INestApplication<App>;
  const get = (path: string) => request(app.getHttpServer()).get(path);
  const one = async <T>(sql: string, params: unknown[]) =>
    (await db.query<{ id: T }>(sql, params)).rows[0].id;

  const category = async (
    slug: string,
    parent: string | null,
    status = 'ACTIVE',
  ) => {
    const id = await one<string>(
      `INSERT INTO app.categories (parent_id, slug, name_ar, name_en, status, updated_at)
       VALUES ($1, $2, $3, $4, $5::app.catalog_status, now()) RETURNING id`,
      [parent, slug, `صنف ${slug}`, `Category ${slug}`, status],
    );
    ids.categories.push(id);
    return id;
  };
  const product = async (
    slug: string,
    categoryId: string,
    nameAr: string,
    status = 'ACTIVE',
  ) => {
    const id = await one<string>(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at)
       VALUES ($1, $2, $3, $4, 'وصف', 'Description', $5::app.catalog_status, now()) RETURNING id`,
      [categoryId, slug, nameAr, `Product ${slug}`, status],
    );
    ids.products.push(id);
    return id;
  };
  const variant = async (productId: string, mode: string, label: string) => {
    const id = await one<string>(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at)
       VALUES ($1, $2, $3::app.fulfillment_mode, $4, now()) RETURNING id`,
      [
        productId,
        `SKU-${t}-${label}`.toUpperCase(),
        mode,
        JSON.stringify({ size: label }),
      ],
    );
    ids.variants.push(id);
    return id;
  };
  const price = (variantId: string, amount: number, offset: string) =>
    db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by)
       VALUES ($1, $2, 'JOD', now() + $3::interval, $4)`,
      [variantId, amount, offset, ids.user],
    );
  const warehouse = async (code: string, active: boolean) => {
    const id = await one<string>(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, updated_at)
       VALUES ($1, 'مستودع', 'Warehouse', 'synthetic', '+962790000000', 'w@example.test', now()) RETURNING id`,
      [code],
    );
    ids.warehouses.push(id);
    if (active) {
      await db.query(
        `UPDATE app.warehouses SET status = 'ACTIVE' WHERE id = $1`,
        [id],
      );
    }
    const location = await one<string>(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [id],
    );
    ids.locations.push(location);
    return location;
  };
  const stock = async (
    variantId: string,
    location: string,
    quantity: number,
  ) => {
    const inv = await one<string>(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [variantId, location],
    );
    ids.inventory.push(inv);
    if (quantity > 0) {
      await db.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id)
         VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
        [inv, `op-${t}-${inv}`, quantity, ids.user],
      );
    }
  };
  const supplier = async (code: string, status: string) => {
    const id = await one<string>(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at)
       VALUES ($1, 'مورد سري', 'Secret Supplier', $2::app.operational_status, now()) RETURNING id`,
      [code, status],
    );
    ids.suppliers.push(id);
    return id;
  };
  const offer = async (
    supplierId: string,
    variantId: string,
    active = true,
    fresh = true,
  ) => {
    const offerId = await one<string>(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at)
       VALUES ($1, $2, $3, 9, $4, now()) RETURNING id`,
      [supplierId, variantId, `EXT-${t}-${variantId.slice(-6)}`, active],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by)
       VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + $4::interval, $2, $3)`,
      [offerId, `obs-${offerId}`, ids.user, fresh ? '1 day' : '-1 second'],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by)
       VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offerId, ids.user],
    );
  };
  const listed = async (query: string) =>
    (await get(`/catalog/products?${query}`).expect(200)).body as {
      items: Card[];
      total: number;
      page: number;
      pageSize: number;
    };
  const slug = (name: string) => `p-${t}-${name}`;

  beforeAll(async () => {
    await db.connect();
    ids.user = await one<string>(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      [],
    );
    const root = await category(`c-${t}`, null);
    const kids = await category(`c-${t}-kids`, root);
    const old = await category(`c-${t}-old`, root, 'ARCHIVED');
    const live = await warehouse(`W${t}A`.toUpperCase(), true);
    const idle = await warehouse(`W${t}B`.toUpperCase(), false);
    const goodSupplier = await supplier(`S${t}A`.toUpperCase(), 'ACTIVE');
    const offSupplier = await supplier(`S${t}B`.toUpperCase(), 'INACTIVE');

    const coffee = await variant(
      await product(slug('stock'), root, 'قهوة أصيلة'),
      'WAREHOUSE',
      'stock',
    );
    await price(coffee, 1250, '-1 day');
    await stock(coffee, live, 5);

    const empty = await variant(
      await product(slug('empty'), kids, 'شاي'),
      'WAREHOUSE',
      'empty',
    );
    await price(empty, 3000, '-1 day');
    await stock(empty, live, 0);
    await stock(empty, idle, 7);

    const drop = await variant(
      await product(slug('drop'), root, 'عسل'),
      'DROPSHIPPING',
      'drop',
    );
    await price(drop, 500, '-1 day');
    await offer(goodSupplier, drop);

    const dropOff = await variant(
      await product(slug('drop-off'), root, 'تمر'),
      'DROPSHIPPING',
      'dropoff',
    );
    await price(dropOff, 700, '-1 day');
    await offer(offSupplier, dropOff);

    const dropIdle = await variant(
      await product(slug('drop-idle'), root, 'زعتر'),
      'DROPSHIPPING',
      'dropidle',
    );
    await price(dropIdle, 800, '-1 day');
    await offer(goodSupplier, dropIdle, false);

    const dropStale = await variant(
      await product(slug('drop-stale'), root, 'لوز'),
      'DROPSHIPPING',
      'dropstale',
    );
    await price(dropStale, 850, '-1 day');
    await offer(goodSupplier, dropStale, true, false);

    const hybrid = await variant(
      await product(slug('hybrid'), root, 'زيت'),
      'HYBRID',
      'hybrid',
    );
    await price(hybrid, 900, '-1 day');
    await stock(hybrid, idle, 3);
    await offer(goodSupplier, hybrid);

    const archived = await variant(
      await product(slug('archived'), root, 'مؤرشف', 'ARCHIVED'),
      'WAREHOUSE',
      'archived',
    );
    await price(archived, 100, '-1 day');
    await stock(archived, live, 5);

    const noPriceProduct = await product(slug('noprice'), root, 'بلا سعر');
    await variant(noPriceProduct, 'WAREHOUSE', 'noprice');
    const future = await variant(noPriceProduct, 'WAREHOUSE', 'future');
    await price(future, 100, '+1 day');

    const oldCat = await variant(
      await product(slug('oldcat'), old, 'قديم'),
      'WAREHOUSE',
      'oldcat',
    );
    await price(oldCat, 100, '-1 day');
    await stock(oldCat, live, 5);

    const multi = await product(slug('multi'), root, 'هيل');
    const gone = await variant(multi, 'WAREHOUSE', 'gone');
    await price(gone, 100, '-1 day');
    await db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED' WHERE id = $1`,
      [gone],
    );
    const big = await variant(multi, 'WAREHOUSE', 'big');
    await price(big, 2500, '-2 days');
    await price(big, 2000, '-1 day');
    await price(big, 1, '+1 day');
    await stock(big, live, 1);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest;
  });

  afterAll(async () => {
    await db.query(
      'DELETE FROM app.stock_movements WHERE inventory_id = ANY($1)',
      [ids.inventory],
    );
    await db.query('DELETE FROM app.inventory WHERE id = ANY($1)', [
      ids.inventory,
    ]);
    await db.query(
      'DELETE FROM app.supplier_availability_observations WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE variant_id = ANY($1))',
      [ids.variants],
    );
    await db.query(
      'DELETE FROM app.supplier_offer_costs WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE variant_id = ANY($1))',
      [ids.variants],
    );
    await db.query(
      'DELETE FROM app.supplier_offers WHERE variant_id = ANY($1)',
      [ids.variants],
    );
    await db.query(
      'DELETE FROM app.variant_prices WHERE variant_id = ANY($1)',
      [ids.variants],
    );
    await db.query('DELETE FROM app.product_variants WHERE id = ANY($1)', [
      ids.variants,
    ]);
    await db.query('DELETE FROM app.products WHERE id = ANY($1)', [
      ids.products,
    ]);
    await db.query(
      'DELETE FROM app.categories WHERE id = ANY($1) AND parent_id IS NOT NULL',
      [ids.categories],
    );
    await db.query('DELETE FROM app.categories WHERE id = ANY($1)', [
      ids.categories,
    ]);
    await db.query('DELETE FROM app.inventory_locations WHERE id = ANY($1)', [
      ids.locations,
    ]);
    await db.query('DELETE FROM app.warehouses WHERE id = ANY($1)', [
      ids.warehouses,
    ]);
    await db.query('DELETE FROM app.suppliers WHERE id = ANY($1)', [
      ids.suppliers,
    ]);
    await db.query('DELETE FROM app.users WHERE id = $1', [ids.user]);
    await db.end();
    await app.close();
  });

  it('lists only live categories with their parent', async () => {
    const res = await get('/catalog/categories').expect(200);
    const mine = (
      res.body as { slug: string; parentSlug: string | null }[]
    ).filter((c) => c.slug.startsWith(`c-${t}`));
    expect(mine).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: `c-${t}`, parentSlug: null }),
        expect.objectContaining({ slug: `c-${t}-kids`, parentSlug: `c-${t}` }),
      ]),
    );
    expect(mine).toHaveLength(2);
  });

  it('gives each category the first clean picture of its newest listed product', async () => {
    type Tile = {
      slug: string;
      coverSlug: string | null;
      coverImageId: string | null;
    };
    const tiles = async () =>
      new Map(
        ((await get('/catalog/categories').expect(200)).body as Tile[]).map(
          (c) => [c.slug, [c.coverSlug, c.coverImageId]],
        ),
      );
    const productId = (name: string) =>
      one<string>('SELECT id FROM app.products WHERE slug = $1', [slug(name)]);
    const picture = async (name: string, status = 'CLEAN', position = 0) =>
      one<string>(
        `INSERT INTO app.product_images (product_id, object_key, position, scan_status)
         VALUES ($1, $2, $3, $4::app.image_scan_status) RETURNING id`,
        [
          await productId(name),
          `products/${await productId(name)}/${t}-${name}-${status}-${position}.png`,
          position,
          status,
        ],
      );
    const owners = await Promise.all(
      ['stock', 'empty', 'archived', 'noprice'].map(productId),
    );
    expect((await tiles()).get(`c-${t}`)).toEqual([null, null]);
    try {
      await picture('stock', 'PENDING');
      await picture('archived');
      await picture('noprice');
      expect((await tiles()).get(`c-${t}`)).toEqual([null, null]);
      const stockSecond = await picture('stock', 'CLEAN', 2);
      const stockFirst = await picture('stock', 'CLEAN', 1);
      expect((await tiles()).get(`c-${t}`)).toEqual([
        slug('stock'),
        stockFirst,
      ]);
      expect(stockSecond).not.toBe(stockFirst);
      expect((await tiles()).get(`c-${t}-kids`)).toEqual([null, null]);
      const tea = await picture('empty');
      expect((await tiles()).get(`c-${t}-kids`)).toEqual([slug('empty'), tea]);
      expect((await tiles()).get(`c-${t}`)).toEqual([slug('empty'), tea]);
      const text = JSON.stringify((await get('/catalog/categories')).body);
      expect(text).not.toContain('products/');
      expect(text).not.toContain('.png');
    } finally {
      await db.query(
        'DELETE FROM app.product_images WHERE product_id = ANY($1)',
        [owners],
      );
    }
  });

  it('lists live products of a category and its children with server availability', async () => {
    const page = await listed(`category=c-${t}&sort=price_asc`);
    expect(page.items.map((i) => [i.slug, i.priceFils, i.available])).toEqual([
      [slug('drop'), 500, true],
      [slug('drop-off'), 700, false],
      [slug('drop-idle'), 800, false],
      [slug('drop-stale'), 850, false],
      [slug('hybrid'), 900, true],
      [slug('stock'), 1250, true],
      [slug('multi'), 2000, true],
      [slug('empty'), 3000, false],
    ]);
    expect(page).toMatchObject({ total: 8, page: 1, pageSize: 24 });
    const desc = await listed(`category=c-${t}&sort=price_desc`);
    expect(desc.items.map((i) => i.slug)[0]).toBe(slug('empty'));
    const kids = await listed(`category=c-${t}-kids`);
    expect(kids.items.map((i) => i.slug)).toEqual([slug('empty')]);
    expect((await listed(`category=c-${t}-old`)).items).toEqual([]);
    expect((await listed(`category=c-${t}&page=2`)).items).toEqual([]);
  });

  it('never reveals the source, stock counts or internal codes', async () => {
    const page = await get(`/catalog/products?category=c-${t}`).expect(200);
    const detail = await get(`/catalog/products/${slug('hybrid')}`).expect(200);
    for (const text of [
      JSON.stringify(page.body),
      JSON.stringify(detail.body),
    ]) {
      for (const secret of [
        'DROPSHIPPING',
        'HYBRID',
        'WAREHOUSE',
        'Secret',
        'SKU-',
        'EXT-',
        'lead',
        'onHand',
        'reserved',
        'fulfillment',
      ]) {
        expect({ secret, found: text.includes(secret) }).toEqual({
          secret,
          found: false,
        });
      }
    }
    expect(Object.keys(detail.body as object).sort()).toEqual([
      'category',
      'currency',
      'descriptionAr',
      'descriptionEn',
      'images',
      'nameAr',
      'nameEn',
      'slug',
      'variants',
    ]);
    expect(
      Object.keys((detail.body as { variants: object[] }).variants[0]).sort(),
    ).toEqual(['attributes', 'available', 'id', 'priceFils']);
  });

  it('shows only clean images, in order, without storage keys', async () => {
    const detail = async () =>
      (await get(`/catalog/products/${slug('multi')}`).expect(200)).body as {
        images: { id: string; variantId: string | null }[];
      };
    const card = async () =>
      (
        (await get(`/catalog/products?q=${slug('multi')}`).expect(200))
          .body as {
          items: { slug: string; imageId: string | null }[];
        }
      ).items.find((i) => i.slug === slug('multi'));
    expect((await detail()).images).toEqual([]);
    expect((await card())?.imageId).toBeNull();
    const productId = (
      await db.query<{ id: string }>(
        'SELECT id FROM app.products WHERE slug = $1',
        [slug('multi')],
      )
    ).rows[0].id;
    const add = async (position: number, status: string, tagKey: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO app.product_images (product_id, object_key, position, scan_status) VALUES ($1, $2, $3, $4::app.image_scan_status) RETURNING id`,
          [
            productId,
            `products/${productId}/${t}-${tagKey}.png`,
            position,
            status,
          ],
        )
      ).rows[0].id;
    const otherId = (
      await db.query<{ id: string }>(
        'SELECT id FROM app.products WHERE slug = $1',
        [slug('hybrid')],
      )
    ).rows[0].id;
    const foreign = (
      await db.query<{ id: string }>(
        `INSERT INTO app.product_images (product_id, object_key, position, scan_status) VALUES ($1, $2, 0, 'CLEAN') RETURNING id`,
        [otherId, `products/${otherId}/${t}-z.png`],
      )
    ).rows[0].id;
    const pending = await add(0, 'PENDING', 'a');
    const rejected = await add(1, 'REJECTED', 'b');
    const second = await add(3, 'CLEAN', 'c');
    const first = await add(2, 'CLEAN', 'd');
    try {
      const found = await detail();
      expect(found.images.map((i) => i.id)).toEqual([first, second]);
      expect(found.images.map((i) => i.id)).not.toContain(pending);
      expect(found.images.map((i) => i.id)).not.toContain(rejected);
      expect(Object.keys(found.images[0]).sort()).toEqual(['id', 'variantId']);
      expect((await card())?.imageId).toBe(first);
      expect(found.images.map((i) => i.id)).not.toContain(foreign);
      expect((await card())?.imageId).not.toBe(foreign);
      const text = JSON.stringify([await detail(), await card()]);
      expect(text).not.toContain('object_key');
      expect(text).not.toContain('products/');
      expect(text).not.toContain('.png');
    } finally {
      await db.query(
        'DELETE FROM app.product_images WHERE product_id = ANY($1)',
        [[productId, otherId]],
      );
    }
  });

  it('returns product detail with current prices and hides what is not for sale', async () => {
    const multi = (await get(`/catalog/products/${slug('multi')}`).expect(200))
      .body as {
      variants: { priceFils: number; attributes: { size: string } }[];
    };
    expect(multi.variants.map((v) => [v.attributes.size, v.priceFils])).toEqual(
      [['big', 2000]],
    );
    for (const name of ['archived', 'noprice', 'oldcat']) {
      await get(`/catalog/products/${slug(name)}`)
        .expect(404)
        .expect({ error: 'not_found' });
    }
    await get('/catalog/products/Not_A_Slug').expect(404);
  });

  it('searches Arabic text without hamza, taa marbuta or diacritic differences', async () => {
    const found = await listed(
      `category=c-${t}&q=${encodeURIComponent('قهوه اصيله')}`,
    );
    expect(found.items.map((i) => i.slug)).toEqual([slug('stock')]);
    const marked = await listed(
      `category=c-${t}&q=${encodeURIComponent('قَهْوَة')}`,
    );
    expect(marked.items.map((i) => i.slug)).toEqual([slug('stock')]);
    expect((await listed(`category=c-${t}&q=%25`)).items).toEqual([]);
    expect((await listed(`category=c-${t}&q=_`)).items).toEqual([]);
    const english = await listed(
      `category=c-${t}&q=${encodeURIComponent(`PRODUCT P-${t}-HYBRID`)}`,
    );
    expect(english.items.map((i) => i.slug)).toEqual([slug('hybrid')]);
  });

  it('names the variant only for a product with exactly one variant for sale', async () => {
    const page = await listed(`category=c-${t}`);
    const card = (name: string) =>
      page.items.find((i) => i.slug === slug(name));
    const variantOf = async (name: string, label: string) =>
      one<string>(
        `SELECT v.id FROM app.product_variants v JOIN app.products p ON p.id = v.product_id
          WHERE p.slug = $1 AND v.sku = $2`,
        [slug(name), `SKU-${t}-${label}`.toUpperCase()],
      );
    expect(card('stock')?.singleVariantId).toBe(
      await variantOf('stock', 'stock'),
    );
    expect(card('multi')?.singleVariantId).toBe(
      await variantOf('multi', 'big'),
    );
    expect(card('empty')?.singleVariantId).toBe(
      await variantOf('empty', 'empty'),
    );
    expect(Object.keys(card('stock') as object).sort()).toEqual([
      'available',
      'imageId',
      'nameAr',
      'nameEn',
      'priceFils',
      'singleVariantId',
      'slug',
    ]);

    const pairCategory = await category(`c-${t}-pair`, null);
    const pair = await product(slug('pair'), pairCategory, 'بن');
    const small = await variant(pair, 'WAREHOUSE', 'pair-small');
    await price(small, 600, '-1 day');
    const large = await variant(pair, 'WAREHOUSE', 'pair-large');
    await price(large, 900, '-1 day');
    const both = await listed(`category=c-${t}-pair`);
    expect(both.items.map((i) => [i.slug, i.singleVariantId])).toEqual([
      [slug('pair'), null],
    ]);
    await db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED' WHERE id = $1`,
      [large],
    );
    const left = await listed(`category=c-${t}-pair`);
    expect(left.items.map((i) => i.singleVariantId)).toEqual([small]);
  });

  it('refuses malformed listing queries', async () => {
    for (const query of [
      'sort=cheap',
      'page=0',
      'page=1001',
      'q=a&q=b',
      'extra=1',
      `q=${'x'.repeat(65)}`,
    ]) {
      await get(`/catalog/products?${query}`)
        .expect(400)
        .expect({ error: 'invalid_request' });
    }
  });
});
