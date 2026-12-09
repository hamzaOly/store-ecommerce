import { World } from './stage7-world.js';

type Json = { id?: string; status?: string; reason?: string; outcome?: string };

const NONE = '0198a000-0000-7000-8000-000000000000';

describe('publishing a draft product (db)', () => {
  const w = new World();
  let category = '';
  let counter = 0;

  beforeAll(async () => {
    await w.start();
    category = await w.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`pb-c-${w.t}`],
    );
  });
  afterAll(async () => {
    await w.stop();
  });

  const draft = async (into = category) => {
    counter += 1;
    const slug = `pb-${w.t}-${String(counter)}`;
    const res = await w
      .post(
        '/staff/catalog/products',
        { categoryId: into, slug, nameAr: 'ا', nameEn: slug },
        w.staff.owner,
      )
      .expect(201);
    return { id: (res.body as Json).id ?? '', slug };
  };
  const item = async (product: string) => {
    counter += 1;
    const res = await w
      .post(
        `/staff/catalog/products/${product}/variants`,
        {
          sku: `PB-${w.t.toUpperCase()}-${String(counter)}`,
          fulfillmentMode: 'WAREHOUSE',
          attributes: {},
        },
        w.staff.owner,
      )
      .expect(201);
    return (res.body as Json).id ?? '';
  };
  const price = (variant: string) =>
    w
      .post(
        `/staff/variants/${variant}/prices`,
        { amountFils: 2500 },
        w.staff.owner,
      )
      .expect(201);
  const publish = (id: string, cookie: string | undefined = w.staff.owner) =>
    w.post(`/staff/catalog/products/${id}/publish`, {}, cookie);
  const statusOf = (id: string) =>
    w.one('SELECT status::text AS id FROM app.products WHERE id = $1', [id]);

  it('creates every new product as a draft that the store does not show', async () => {
    const made = await draft();
    expect(await statusOf(made.id)).toBe('DRAFT');
    expect((await w.get(`/catalog/products/${made.slug}`)).status).toBe(404);
  });

  it('refuses to publish until there is an active item with a current price', async () => {
    const made = await draft();
    const none = await publish(made.id);
    expect([none.status, (none.body as Json).reason]).toEqual([
      409,
      'no_active_item',
    ]);
    const variant = await item(made.id);
    const unpriced = await publish(made.id);
    expect([unpriced.status, (unpriced.body as Json).reason]).toEqual([
      409,
      'no_price',
    ]);
    await w
      .post(`/staff/catalog/variants/${variant}/archive`, {}, w.staff.owner)
      .expect(200);
    expect((await publish(made.id)).body).toEqual({
      error: 'conflict',
      reason: 'no_active_item',
    });
    await w
      .post(`/staff/catalog/variants/${variant}/restore`, {}, w.staff.owner)
      .expect(200);
    await price(variant);
    const done = await publish(made.id);
    expect([done.status, (done.body as Json).status]).toEqual([200, 'ACTIVE']);
    expect((await w.get(`/catalog/products/${made.slug}`)).status).toBe(200);
    expect(await statusOf(made.id)).toBe('ACTIVE');
  });

  it('publishes once, writes one audit row and answers the same again', async () => {
    const made = await draft();
    await price(await item(made.id));
    await publish(made.id).expect(200);
    const again = await publish(made.id);
    expect([again.status, (again.body as Json).status]).toEqual([
      200,
      'ACTIVE',
    ]);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_type = 'product' AND entity_id = $1 AND action = 'publish' AND actor_id = $2`,
        [made.id, w.ids.owner],
      ),
    ).toBe(1);
  });

  it('refuses an archived category and an archived product, and a missing one', async () => {
    const other = await w.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`pb-o-${w.t}`],
    );
    const inOther = await draft(other);
    await price(await item(inOther.id));
    await w.db.query(
      `UPDATE app.categories SET status = 'ARCHIVED' WHERE id = $1`,
      [other],
    );
    expect((await publish(inOther.id)).body).toEqual({
      error: 'conflict',
      reason: 'reference_archived',
    });
    const gone = await draft();
    await w
      .post(`/staff/catalog/products/${gone.id}/archive`, {}, w.staff.owner)
      .expect(200);
    expect((await publish(gone.id)).body).toEqual({
      error: 'conflict',
      reason: 'archived_product',
    });
    await publish(NONE).expect(404);
  });

  it('does not let the restore route publish a draft, and archives a draft', async () => {
    const made = await draft();
    const restore = await w.post(
      `/staff/catalog/products/${made.id}/restore`,
      {},
      w.staff.owner,
    );
    expect([restore.status, (restore.body as Json).reason]).toEqual([
      409,
      'draft_product',
    ]);
    expect(await statusOf(made.id)).toBe('DRAFT');
    await w
      .post(`/staff/catalog/products/${made.id}/archive`, {}, w.staff.owner)
      .expect(200);
    expect(await statusOf(made.id)).toBe('ARCHIVED');
    await w
      .post(`/staff/catalog/products/${made.id}/restore`, {}, w.staff.owner)
      .expect(200);
    expect(await statusOf(made.id)).toBe('ACTIVE');
  });

  it('keeps a category busy while it holds a draft', async () => {
    const own = await w.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`pb-b-${w.t}`],
    );
    const made = await draft(own);
    const busy = await w.post(
      `/staff/catalog/categories/${own}/archive`,
      {},
      w.staff.owner,
    );
    expect([busy.status, (busy.body as Json).reason]).toEqual([
      409,
      'has_active_children',
    ]);
    await w
      .post(`/staff/catalog/products/${made.id}/archive`, {}, w.staff.owner)
      .expect(200);
    await w
      .post(`/staff/catalog/categories/${own}/archive`, {}, w.staff.owner)
      .expect(200);
  });

  it('deletes a draft with its item instead of archiving it', async () => {
    const made = await draft();
    await item(made.id);
    const res = await w.del(
      `/staff/catalog/products/${made.id}`,
      w.staff.owner,
    );
    expect([res.status, (res.body as Json).outcome]).toEqual([200, 'DELETED']);
    expect(
      await w.count('SELECT count(*) AS n FROM app.products WHERE id = $1', [
        made.id,
      ]),
    ).toBe(0);
  });

  it('archives a draft whose item is still referenced', async () => {
    const made = await draft();
    const variant = await item(made.id);
    const supplier = await w.one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`PB-${w.t}`],
    );
    await w.db.query(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, false, now())`,
      [supplier, variant, `PB-X-${w.t}`],
    );
    const res = await w.del(
      `/staff/catalog/products/${made.id}`,
      w.staff.owner,
    );
    expect([res.status, (res.body as Json).outcome]).toEqual([200, 'ARCHIVED']);
    expect(await statusOf(made.id)).toBe('ARCHIVED');
  });

  it('needs the catalog right and a session', async () => {
    const made = await draft();
    await price(await item(made.id));
    await publish(made.id, w.staff.keeper).expect(403);
    await w.post(`/staff/catalog/products/${made.id}/publish`, {}).expect(401);
    expect(await statusOf(made.id)).toBe('DRAFT');
  });
});
