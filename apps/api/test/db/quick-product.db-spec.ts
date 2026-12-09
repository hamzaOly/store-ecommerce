import { randomUUID } from 'node:crypto';
import { World } from './stage7-world.js';

type Made = {
  id: string;
  variantId: string;
  slug: string;
  sku: string;
  replayed: boolean;
  reason?: string;
  error?: string;
};

describe('one-step product create (db)', () => {
  const w = new World();
  let category = '';
  let location = '';
  let prefix = '';

  const body = (over: Record<string, unknown> = {}) => ({
    requestKey: randomUUID(),
    categoryId: category,
    nameAr: 'قميص',
    nameEn: `Quick Shirt ${w.t}`,
    amountFils: 4500,
    quantity: 5,
    ...over,
  });
  const send = (payload: unknown, who = w.staff.owner) =>
    w.post('/staff/catalog/quick-products', payload, who);
  const products = (name: string) =>
    w.count('SELECT count(*) AS n FROM app.products WHERE name_en = $1', [
      name,
    ]);

  beforeAll(async () => {
    await w.start();
    await w.variant('WAREHOUSE');
    category = await w.one(
      'SELECT category_id AS id FROM app.products WHERE slug = $1',
      [`s7-p-${w.t}`],
    );
    const slug = await w.one(
      'SELECT slug AS id FROM app.categories WHERE id = $1',
      [category],
    );
    prefix = slug
      .replace(/[^a-z0-9]/gi, '')
      .toUpperCase()
      .slice(0, 3);
    location = await w.one(
      `SELECT l.id FROM app.inventory_locations l
         JOIN app.warehouses wh ON wh.id = l.warehouse_id
        WHERE wh.code LIKE $1 LIMIT 1`,
      [`S7W${w.t}%`.toUpperCase()],
    );
  });
  afterAll(async () => {
    await w.stop();
  });

  it('saves nothing when the stock step cannot run', async () => {
    const name = `No Grant ${w.t}`;
    const res = await send(body({ nameEn: name }));
    expect(res.status).toBe(409);
    expect((res.body as Made).reason).toBe('no_location_grant');
    expect(await products(name)).toBe(0);
  });

  it('refuses an archived category and saves nothing', async () => {
    const archived = await w.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, status, updated_at)
       VALUES ($1, 'ا', 'Old', 'ARCHIVED', now()) RETURNING id`,
      [`old-${w.t}`],
    );
    const name = `Archived Category ${w.t}`;
    const res = await send(
      body({ nameEn: name, categoryId: archived, quantity: 0 }),
    );
    expect(res.status).toBe(409);
    expect((res.body as Made).reason).toBe('reference_archived');
    expect(await products(name)).toBe(0);
  });

  it('refuses a category that does not exist and saves nothing', async () => {
    const name = `Missing Category ${w.t}`;
    const res = await send(
      body({ nameEn: name, categoryId: randomUUID(), quantity: 0 }),
    );
    expect(res.status).toBe(409);
    expect((res.body as Made).reason).toBe('reference_missing');
    expect(await products(name)).toBe(0);
  });

  it('makes product, item, price and stock in one save', async () => {
    await w.db.query(
      'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
      [w.ids.owner, location, w.admin],
    );
    const res = await send(body());
    expect(res.status).toBe(201);
    const made = res.body as Made;
    expect(made.slug).toBe(`quick-shirt-${w.t}`);
    expect(made.sku).toMatch(new RegExp(`^${prefix}-\\d{4}$`));
    const mode = await w.one(
      'SELECT fulfillment_mode::text AS id FROM app.product_variants WHERE id = $1',
      [made.variantId],
    );
    expect(mode).toBe('WAREHOUSE');
    const onHand = await w.one(
      'SELECT on_hand::text AS id FROM app.inventory WHERE variant_id = $1',
      [made.variantId],
    );
    expect(onHand).toBe('5');
    expect((await w.get(`/catalog/products/${made.slug}`)).status).toBe(404);
    const audits = await w.count(
      `SELECT count(*) AS n FROM app.audit_logs
        WHERE actor_id = $1 AND entity_id = ANY($2::uuid[])`,
      [w.ids.owner, [made.id, made.variantId]],
    );
    expect(audits).toBe(3);
    const stock = await w.count(
      `SELECT count(*) AS n FROM app.audit_logs a JOIN app.inventory i ON i.id = a.entity_id
        WHERE i.variant_id = $1 AND a.action = 'stock.initial'`,
      [made.variantId],
    );
    expect(stock).toBe(1);
    const status = await w.one(
      'SELECT status::text AS id FROM app.products WHERE id = $1',
      [made.id],
    );
    expect(status).toBe('DRAFT');
    await w
      .post(`/staff/catalog/products/${made.id}/publish`, {}, w.staff.owner)
      .expect(200);
    expect((await w.get(`/catalog/products/${made.slug}`)).status).toBe(200);
  });

  it('returns the same product when the same save is sent twice', async () => {
    const name = `Twice ${w.t}`;
    const payload = body({ nameEn: name });
    const first = await send(payload);
    const again = await send(payload);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect((again.body as Made).id).toBe((first.body as Made).id);
    expect((again.body as Made).replayed).toBe(true);
    expect(await products(name)).toBe(1);
  });

  it('picks a free slug and the next SKU for a repeated name', async () => {
    const a = (await send(body({ nameEn: `Same ${w.t}` }))).body as Made;
    const b = (await send(body({ nameEn: `Same ${w.t}` }))).body as Made;
    expect(b.slug).toBe(`${a.slug}-2`);
    const n = (sku: string) => Number(sku.split('-').pop());
    expect(n(b.sku)).toBe(n(a.sku) + 1);
  });

  it('needs no location when the quantity is zero', async () => {
    const res = await send(body({ nameEn: `Zero ${w.t}`, quantity: 0 }));
    expect(res.status).toBe(201);
    const rows = await w.count(
      'SELECT count(*) AS n FROM app.inventory WHERE variant_id = $1',
      [(res.body as Made).variantId],
    );
    expect(rows).toBe(0);
  });

  it('rejects bad input and saves nothing', async () => {
    const name = `Bad ${w.t}`;
    for (const over of [
      { amountFils: 0 },
      { amountFils: 1.5 },
      { quantity: -1 },
      { nameAr: '   ' },
      { requestKey: 'x' },
      { slug: 'manual' },
    ]) {
      const res = await send(body({ nameEn: name, ...over }));
      expect(res.status).toBe(400);
    }
    expect(await products(name)).toBe(0);
  });

  it('refuses staff without catalog and price rights', async () => {
    const res = await send(body({ nameEn: `Sales ${w.t}` }), w.staff.sales);
    expect(res.status).toBe(403);
  });

  it('asks for the step-up code on an old sign-in', async () => {
    const res = await send(body(), await w.stale('owner'));
    expect(res.status).toBe(403);
    expect((res.body as Made).error).toBe('step_up_required');
  });
});
