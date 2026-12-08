import { World, type Placed } from './stage7-world.js';

type Json = { status?: string; reason?: string; error?: string };

describe('product delete is an archive (db)', () => {
  const w = new World();
  let wallet = '';
  let product = '';
  let slug = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('pdwallet');
    slug = `s7-p-${w.t}`;
    product = await w.one('SELECT id FROM app.products WHERE slug = $1', [
      slug,
    ]);
    await w.variant('DROPSHIPPING');
  });
  afterAll(async () => {
    await w.stop();
  });

  const base = () => `/staff/catalog/products/${product}`;
  const call = (action: 'archive' | 'restore', as = 'owner') =>
    w.post(`${base()}/${action}`, {}, w.staff[as]);
  const status = async () =>
    (
      await w.db.query<{ status: string }>(
        'SELECT status::text FROM app.products WHERE id = $1',
        [product],
      )
    ).rows[0].status;
  const audits = async (action: string) =>
    w.count(
      'SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = $2',
      [product, action],
    );
  const step = (p: Placed, name: string) =>
    w.post(`/staff/sales/orders/${p.reference}/${name}`, {}, w.staff.sales);

  it('hides the product from the store at once and keeps every row', async () => {
    await w.get(`/catalog/products/${slug}`).expect(200);
    const res = await call('archive').expect(200);
    expect((res.body as Json).status).toBe('ARCHIVED');
    await w.get(`/catalog/products/${slug}`).expect(404);
    expect(
      await w.count('SELECT count(*) AS n FROM app.products WHERE id = $1', [
        product,
      ]),
    ).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.product_variants WHERE product_id = $1 AND status = 'ARCHIVED'`,
        [product],
      ),
    ).toBeGreaterThan(0);
    expect(await audits('archive')).toBe(1);
    const actor = await w.one(
      `SELECT actor_id AS id FROM app.audit_logs WHERE entity_id = $1 AND action = 'archive'`,
      [product],
    );
    expect(actor).toBe(w.ids.owner);
  });

  it('lists it as archived and restores it', async () => {
    const archived = (
      await w.get('/staff/catalog/products?status=ARCHIVED', w.staff.owner)
    ).body as { items: { id: string }[] };
    expect(archived.items.map((i) => i.id)).toContain(product);
    const active = (
      await w.get('/staff/catalog/products?status=ACTIVE', w.staff.owner)
    ).body as { items: { id: string }[] };
    expect(active.items.map((i) => i.id)).not.toContain(product);
    await call('restore').expect(200);
    expect(await status()).toBe('ACTIVE');
    expect(await audits('restore')).toBe(1);
  });

  it('does not count a delivered order as open work', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    const total = (
      await w.db.query<{ total: number }>(
        `SELECT products_total_fils AS total FROM app.order_versions WHERE order_id = $1 ORDER BY version_number DESC LIMIT 1`,
        [p.id],
      )
    ).rows[0].total;
    await w.credit(p, wallet, Number(total)).expect(201);
    await step(p, 'prepared').expect(200);
    await step(p, 'out').expect(200);
    expect(
      (
        await w.db.query<{ s: string; o: string }>(
          'SELECT fulfillment_status::text AS s, status::text AS o FROM app.orders WHERE id = $1',
          [p.id],
        )
      ).rows[0],
    ).toEqual({ s: 'DELIVERED', o: 'OPEN' });
    await call('archive').expect(200);
    await call('restore').expect(200);
  });

  it('refuses while an open order holds the product', async () => {
    const open = await w.order(1, { mode: 'DROPSHIPPING' });
    const res = await call('archive').expect(409);
    expect((res.body as Json).reason).toBe('has_open_order');
    expect(await status()).toBe('ACTIVE');
    expect(await audits('archive')).toBe(2);
    await w
      .post(
        `/staff/finance/orders/${open.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
  });

  it('refuses while a stock reservation is held', async () => {
    const held = await w.order(2, { mode: 'WAREHOUSE' });
    expect(await w.reserved(held.inventory ?? '')).toBe(2);
    const res = await call('archive').expect(409);
    expect((res.body as Json).reason).toBe('has_open_reservation');
    expect(await status()).toBe('ACTIVE');
    await w
      .post(
        `/staff/finance/orders/${held.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    expect(await w.reserved(held.inventory ?? '')).toBe(0);
  });

  it('archives once every open order is cancelled', async () => {
    const open = await w.order(1, { mode: 'DROPSHIPPING' });
    await call('archive').expect(409);
    await w
      .post(
        `/staff/finance/orders/${open.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    const pending = await w.count(
      `SELECT count(*) AS n FROM app.orders o JOIN app.order_versions v ON v.order_id = o.id
         JOIN app.order_items i ON i.version_id = v.id JOIN app.product_variants pv ON pv.id = i.variant_id
        WHERE pv.product_id = $1 AND o.status = 'OPEN' AND o.fulfillment_status <> 'DELIVERED'`,
      [product],
    );
    expect(pending).toBe(0);
    await call('archive').expect(200);
    expect(await status()).toBe('ARCHIVED');
  });

  it('refuses the editor erase while an order or reservation holds the product', async () => {
    await call('restore').expect(200);
    const open = await w.order(1, { mode: 'WAREHOUSE' });
    const res = await w.del(base(), w.staff.owner).expect(409);
    expect(['has_open_order', 'has_open_reservation']).toContain(
      (res.body as Json).reason,
    );
    expect(await status()).toBe('ACTIVE');
    expect(await audits('erase')).toBe(0);
    await w
      .post(
        `/staff/finance/orders/${open.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
  });

  it('allows only the catalog permission', async () => {
    await call('restore').expect(200);
    for (const as of ['finance', 'sales', 'keeper']) {
      await call('archive', as).expect(403);
    }
    await w.post(`${base()}/archive`, {}).expect(401);
    expect(await status()).toBe('ACTIVE');
    expect(await audits('archive')).toBe(3);
  });
});
