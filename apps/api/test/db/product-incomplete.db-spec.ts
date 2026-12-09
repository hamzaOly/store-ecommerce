import { World } from './stage7-world.js';

type Json = { id?: string; items?: { slug: string }[] };

describe('an incomplete new product never reaches the store (db)', () => {
  const w = new World();
  let category = '';
  let location = '';
  let slug = '';

  beforeAll(async () => {
    await w.start();
    await w.variant('WAREHOUSE');
    category = await w.one(
      'SELECT category_id AS id FROM app.products WHERE slug = $1',
      [`s7-p-${w.t}`],
    );
    location = await w.one('SELECT id FROM app.inventory_locations LIMIT 1');
    await w.db.query(
      'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
      [w.ids.owner, location, w.admin],
    );
    slug = `whole-${w.t}`;
  });
  afterAll(async () => {
    await w.stop();
  });

  const visible = async () => {
    const detail = await w.get(`/catalog/products/${slug}`);
    const list = await w.get(`/catalog/products?q=${w.t}`);
    const slugs = ((list.body as Json).items ?? []).map((i) => i.slug);
    return { detail: detail.status, listed: slugs.includes(slug) };
  };

  it('stays out of the store at every step until it is published', async () => {
    const created = await w
      .post(
        '/staff/catalog/products',
        { categoryId: category, slug, nameAr: 'ا', nameEn: `Whole ${w.t}` },
        w.staff.owner,
      )
      .expect(201);
    const product = (created.body as Json).id ?? '';
    expect(await visible()).toEqual({ detail: 404, listed: false });

    const made = await w
      .post(
        `/staff/catalog/products/${product}/variants`,
        {
          sku: `WHOLE-${w.t.toUpperCase()}`,
          fulfillmentMode: 'WAREHOUSE',
          attributes: {},
        },
        w.staff.owner,
      )
      .expect(201);
    const variant = (made.body as Json).id ?? '';
    expect(await visible()).toEqual({ detail: 404, listed: false });

    const movement = {
      variantId: variant,
      locationId: location,
      reason: 'INITIAL',
      delta: 7,
      operationKey: `initial-${variant}`,
    };
    const moved = await w.post(
      '/staff/inventory/movements',
      movement,
      w.staff.owner,
    );
    expect(moved.status).toBe(201);
    expect(await visible()).toEqual({ detail: 404, listed: false });

    await w
      .post(
        `/staff/variants/${variant}/prices`,
        { amountFils: 2500 },
        w.staff.owner,
      )
      .expect(201);
    expect(await visible()).toEqual({ detail: 404, listed: false });

    await w
      .post(`/staff/catalog/products/${product}/publish`, {}, w.staff.owner)
      .expect(200);
    expect(await visible()).toEqual({ detail: 200, listed: true });
  });

  it('adds the initial quantity once when the same key is sent again', async () => {
    const variant = await w.one(
      'SELECT id FROM app.product_variants WHERE sku = $1',
      [`WHOLE-${w.t.toUpperCase()}`],
    );
    const again = await w
      .post(
        '/staff/inventory/movements',
        {
          variantId: variant,
          locationId: location,
          reason: 'INITIAL',
          delta: 7,
          operationKey: `initial-${variant}`,
        },
        w.staff.owner,
      )
      .expect(200);
    expect((again.body as { replayed?: boolean }).replayed).toBe(true);
    const onHand = await w.one(
      'SELECT on_hand::text AS id FROM app.inventory WHERE variant_id = $1',
      [variant],
    );
    expect(onHand).toBe('7');
  });
});
