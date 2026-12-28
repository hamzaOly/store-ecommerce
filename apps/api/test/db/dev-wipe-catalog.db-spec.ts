import { randomUUID } from 'node:crypto';
import {
  assertDevDatabase,
  wipeCatalog,
} from '../../scripts/dev-wipe-catalog.ts';
import { seedSyntheticCatalog } from '../../scripts/seed-synthetic-catalog.ts';
import { World } from './stage7-world.js';

describe('dev wipe of products and test orders (db)', () => {
  const w = new World();
  let category = '';
  let real = false;

  const total = (table: string) =>
    w.count(`SELECT count(*) AS n FROM app.${table}`);
  const quick = (nameEn: string) =>
    w.post(
      '/staff/catalog/quick-products',
      {
        requestKey: randomUUID(),
        categoryId: category,
        nameAr: 'ا',
        nameEn,
        amountFils: 1000,
        quantity: 0,
      },
      w.staff.owner,
    );

  beforeAll(async () => {
    await w.start();
    real =
      (await w.count(
        `SELECT (SELECT count(*) FROM app.products WHERE created_at < now() - interval '6 hours')
              + (SELECT count(*) FROM app.orders WHERE created_at < now() - interval '6 hours')
              + (SELECT count(*) FROM app.carts WHERE created_at < now() - interval '6 hours') AS n`,
      )) > 0;
    await w.variant('WAREHOUSE');
    category = await w.one(
      'SELECT category_id AS id FROM app.products WHERE slug = $1',
      [`s7-p-${w.t}`],
    );
  });
  afterAll(async () => {
    await w.stop();
  });

  it('refuses any database but store_dev', () => {
    expect(() => assertDevDatabase('store_prod')).toThrow(/refused/);
    expect(() => assertDevDatabase('store_dev')).not.toThrow();
  });

  it('changes nothing on a dry run', async () => {
    const before = await total('products');
    const report = await wipeCatalog(w.db, false);
    expect(report.wiped).toBe(false);
    expect(report.counts.products).toBe(before);
    expect(await total('products')).toBe(before);
  });

  it('empties products and orders, keeps staff, categories and the audit log', async (ctx) => {
    if (real) {
      ctx.skip();
    }
    expect((await quick(`Wipe ${w.t}`)).status).toBe(201);
    const users = await total('users');
    const categories = await total('categories');
    const locations = await total('inventory_locations');
    const audits = await total('audit_logs');
    const report = await wipeCatalog(w.db, true);
    expect(report.wiped).toBe(true);
    for (const table of [
      'products',
      'product_variants',
      'variant_prices',
      'inventory',
      'stock_movements',
      'product_images',
      'orders',
      'carts',
    ]) {
      expect(await total(table)).toBe(0);
    }
    expect(await total('users')).toBe(users);
    expect(await total('categories')).toBe(categories);
    expect(await total('inventory_locations')).toBe(locations);
    expect(await total('audit_logs')).toBe(audits + 1);
    const row = await w.count(
      `SELECT count(*) AS n FROM app.audit_logs WHERE entity_type = 'catalog' AND action = 'dev.wipe'`,
    );
    expect(row).toBeGreaterThanOrEqual(1);
  });

  it('frees the old names for new products', async (ctx) => {
    if (real) {
      ctx.skip();
    }
    const res = await quick(`Wipe ${w.t}`);
    expect(res.status).toBe(201);
    expect((res.body as { slug: string }).slug).toBe(`wipe-${w.t}`);
  });

  it('seeds the demo products again after a wipe, reusing the demo warehouse and supplier', async (ctx) => {
    if (real) {
      ctx.skip();
    }
    await seedSyntheticCatalog(w.db);
    await wipeCatalog(w.db, true);
    const demo = (sql: string) => w.count(sql);
    expect(
      await demo(
        `SELECT count(*) AS n FROM app.warehouses WHERE code = 'DEMO-WH'`,
      ),
    ).toBe(1);
    expect(await seedSyntheticCatalog(w.db)).toEqual({
      created: true,
      products: 30,
    });
    expect(
      await demo(
        `SELECT count(*) AS n FROM app.products WHERE slug LIKE 'demo-%'`,
      ),
    ).toBe(30);
    expect(
      await demo(
        `SELECT count(*) AS n FROM app.warehouses WHERE code = 'DEMO-WH'`,
      ),
    ).toBe(1);
    expect(
      await demo(
        `SELECT count(*) AS n FROM app.suppliers WHERE code = 'DEMO-SUP'`,
      ),
    ).toBe(1);
    expect(
      await demo(
        `SELECT count(*) AS n FROM app.inventory_locations l JOIN app.warehouses h ON h.id = l.warehouse_id WHERE h.code = 'DEMO-WH'`,
      ),
    ).toBe(1);
    expect(await seedSyntheticCatalog(w.db)).toEqual({
      created: false,
      products: 0,
    });
  });
});
