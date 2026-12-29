import { createHash, randomBytes, randomUUID } from 'node:crypto';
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

const ORIGIN = 'https://store.test';
const CART = '__Host-store_cart';
const SESSION = '__Host-store_session';

type Line = {
  variantId: string;
  quantity: number;
  unitPriceFils: number | null;
  lineTotalFils: number | null;
  purchasable: boolean;
};
type View = { lines: Line[]; subtotalFils: number; itemCount: number };

describe('cart API (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const t = randomBytes(4).toString('hex');
  const made = {
    users: [] as string[],
    products: [] as string[],
    variants: [] as string[],
    inventory: [] as string[],
    category: '',
    warehouse: '',
    location: '',
    supplier: '',
  };
  let staff = '';
  let app: INestApplication<App>;
  const v = {} as Record<
    'stock' | 'drop' | 'out' | 'gone' | 'priced' | 'other' | 'retired',
    string
  >;
  const many: string[] = [];
  const issued: Buffer[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;

  const one = async (sql: string, params: unknown[]) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const product = async (slug: string) => {
    const id = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at)
       VALUES ($1, $2, 'منتج', 'Product', '', '', now()) RETURNING id`,
      [made.category, `cart-${t}-${slug}`],
    );
    made.products.push(id);
    return id;
  };
  const variant = async (
    productId: string,
    mode: string,
    label: string,
    priceFils: number | null,
  ) => {
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at)
       VALUES ($1, $2, $3::app.fulfillment_mode, $4, now()) RETURNING id`,
      [
        productId,
        `CART-${t}-${label}`.toUpperCase(),
        mode,
        JSON.stringify({ size: label }),
      ],
    );
    made.variants.push(id);
    if (priceFils !== null) {
      await db.query(
        `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by)
         VALUES ($1, $2, 'JOD', now() - interval '1 day', $3)`,
        [id, priceFils, staff],
      );
    }
    return id;
  };
  const stock = async (variantId: string, quantity: number) => {
    const inv = await one(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [variantId, made.location],
    );
    made.inventory.push(inv);
    if (quantity > 0) {
      await db.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id)
         VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
        [inv, `cart-${t}-${inv}`, quantity, staff],
      );
    }
  };
  const offer = async (variantId: string) => {
    const offerId = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at)
       VALUES ($1, $2, $3, 5, true, now()) RETURNING id`,
      [made.supplier, variantId, `X-${t}-${variantId.slice(-8)}`],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by)
       VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offerId, `obs-${offerId}`, staff],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by)
       VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offerId, staff],
    );
  };
  const customer = async () => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
      [],
    );
    made.users.push(id);
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at)
       VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
      [id, createHash('sha256').update(token).digest()],
    );
    return { id, cookie: `${SESSION}=${token}` };
  };
  const cookieFrom = (res: request.Response) => {
    const raw =
      (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
    const found = raw.find((c) => c.startsWith(`${CART}=`));
    const token = found?.split(';')[0].slice(CART.length + 1);
    if (token !== undefined && token !== '') {
      issued.push(createHash('sha256').update(token).digest());
    }
    return found;
  };
  const put = (variantId: string, body: object, cookie?: string) => {
    const req = request(app.getHttpServer())
      .put(`/cart/items/${variantId}`)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const del = (variantId: string, cookie?: string) => {
    const req = request(app.getHttpServer())
      .delete(`/cart/items/${variantId}`)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send('{}');
  };
  const view = (cookie?: string) => {
    const req = request(app.getHttpServer()).get('/cart');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req;
  };
  const anonymous = async (variantId: string, quantity: number) => {
    const res = await put(variantId, { quantity }).expect(200);
    const header = cookieFrom(res);
    expect(header).toBeDefined();
    return (header ?? '').split(';')[0];
  };

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    staff = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      [],
    );
    made.users.push(staff);
    made.category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'صنف', 'Category', now()) RETURNING id`,
      [`cart-${t}`],
    );
    made.warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, updated_at)
       VALUES ($1, 'مستودع', 'Warehouse', 'synthetic', '+962790000000', 'w@example.test', now()) RETURNING id`,
      [`C${t}`.toUpperCase()],
    );
    await db.query(
      `UPDATE app.warehouses SET status = 'ACTIVE' WHERE id = $1`,
      [made.warehouse],
    );
    made.location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [made.warehouse],
    );
    made.supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'مورد', 'Supplier', 'ACTIVE', now()) RETURNING id`,
      [`SC${t}`.toUpperCase()],
    );
    const p = await product('main');
    v.stock = await variant(p, 'WAREHOUSE', 'stock', 1250);
    await stock(v.stock, 5);
    v.drop = await variant(p, 'DROPSHIPPING', 'drop', 500);
    await offer(v.drop);
    v.out = await variant(p, 'WAREHOUSE', 'out', 900);
    await stock(v.out, 0);
    v.gone = await variant(p, 'WAREHOUSE', 'gone', 100);
    await stock(v.gone, 5);
    await db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED' WHERE id = $1`,
      [v.gone],
    );
    v.priced = await variant(p, 'WAREHOUSE', 'unpriced', null);
    await stock(v.priced, 5);
    v.other = await variant(p, 'DROPSHIPPING', 'other', 700);
    await offer(v.other);
    const retiredProduct = await product('retired');
    v.retired = await variant(retiredProduct, 'DROPSHIPPING', 'retired', 300);
    await offer(v.retired);
    const bulk = await product('bulk');
    for (let i = 0; i < 51; i += 1) {
      const id = await variant(bulk, 'DROPSHIPPING', `b${i}`, 100);
      await offer(id);
      many.push(id);
    }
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
    await db.query('DELETE FROM app.carts WHERE capability_hash = ANY($1)', [
      issued,
    ]);
    await db.query(
      `DELETE FROM app.carts WHERE user_id = ANY($1) OR id IN (SELECT cart_id FROM app.cart_items WHERE variant_id = ANY($2))`,
      [made.users, made.variants],
    );
    await db.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      made.users,
    ]);
    await db.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [made.users],
    );
    await db.query(
      'DELETE FROM app.stock_movements WHERE inventory_id = ANY($1)',
      [made.inventory],
    );
    await db.query('DELETE FROM app.inventory WHERE id = ANY($1)', [
      made.inventory,
    ]);
    await db.query(
      'DELETE FROM app.supplier_availability_observations WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE variant_id = ANY($1))',
      [made.variants],
    );
    await db.query(
      'DELETE FROM app.supplier_offer_costs WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE variant_id = ANY($1))',
      [made.variants],
    );
    await db.query(
      'DELETE FROM app.supplier_offers WHERE variant_id = ANY($1)',
      [made.variants],
    );
    await db.query(
      'DELETE FROM app.variant_prices WHERE variant_id = ANY($1)',
      [made.variants],
    );
    await db.query('DELETE FROM app.product_variants WHERE id = ANY($1)', [
      made.variants,
    ]);
    await db.query('DELETE FROM app.products WHERE id = ANY($1)', [
      made.products,
    ]);
    await db.query('DELETE FROM app.categories WHERE id = $1', [made.category]);
    await db.query('DELETE FROM app.inventory_locations WHERE id = $1', [
      made.location,
    ]);
    await db.query('DELETE FROM app.warehouses WHERE id = $1', [
      made.warehouse,
    ]);
    await db.query('DELETE FROM app.suppliers WHERE id = $1', [made.supplier]);
    await db.query('DELETE FROM app.users WHERE id = ANY($1)', [made.users]);
    await db.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('starts empty without creating a cart or a cookie', async () => {
    const res = await view().expect(200);
    expect(res.body).toEqual({
      currency: 'JOD',
      lines: [],
      subtotalFils: 0,
      itemCount: 0,
    });
    expect(cookieFrom(res)).toBeUndefined();
  });

  it('creates an anonymous cart with a hashed, secure, 30-day cookie and server prices', async () => {
    const res = await put(v.stock, { quantity: 2 }).expect(200);
    const header = cookieFrom(res) ?? '';
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/Secure/);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).toMatch(/Path=\//);
    expect(header).toMatch(/Max-Age=2592000/);
    const token = header.split(';')[0].slice(CART.length + 1);
    const row = await db.query<{ days: number; plain: boolean }>(
      `SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days,
              capability_hash = convert_to($2, 'UTF8') AS plain
         FROM app.carts WHERE capability_hash = $1`,
      [createHash('sha256').update(token).digest(), token],
    );
    expect(row.rows).toEqual([{ days: 30, plain: false }]);
    const body = res.body as View;
    expect(body.lines).toEqual([
      expect.objectContaining({
        variantId: v.stock,
        quantity: 2,
        unitPriceFils: 1250,
        lineTotalFils: 2500,
        purchasable: true,
      }),
    ]);
    expect(body).toMatchObject({ subtotalFils: 2500, itemCount: 2 });
    const text = JSON.stringify(body);
    expect(text).toContain(`cart-${t}-main`);
    expect(text).not.toContain(`CART-${t}`.toUpperCase());
    expect(text).not.toMatch(
      /WAREHOUSE|DROPSHIPPING|fulfil|onHand|reserved|capability/i,
    );
  });

  it('refuses and marks a variant whose product is archived', async () => {
    const cookie = await anonymous(v.retired, 1);
    const owner = await db.query<{ product_id: string }>(
      'SELECT product_id FROM app.product_variants WHERE id = $1',
      [v.retired],
    );
    await db.query(
      `UPDATE app.products SET status = 'ARCHIVED' WHERE id = $1`,
      [owner.rows[0].product_id],
    );
    await put(v.retired, { quantity: 2 }, cookie)
      .expect(409)
      .expect({ error: 'unavailable' });
    const body = (await view(cookie).expect(200)).body as View;
    expect(body.lines).toEqual([
      expect.objectContaining({ variantId: v.retired, purchasable: false }),
    ]);
    expect(body.subtotalFils).toBe(0);
  });

  it('extends an anonymous cart by 30 days on every change', async () => {
    const cookie = await anonymous(v.drop, 1);
    const hash = createHash('sha256')
      .update(cookie.slice(CART.length + 1))
      .digest();
    await db.query(
      `UPDATE app.carts SET expires_at = now() + interval '1 day' WHERE capability_hash = $1`,
      [hash],
    );
    await put(v.drop, { quantity: 2 }, cookie).expect(200);
    const row = await db.query<{ days: number }>(
      `SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days FROM app.carts WHERE capability_hash = $1`,
      [hash],
    );
    expect(row.rows).toEqual([{ days: 30 }]);
  });

  it('sets, removes and refuses invalid quantities and client prices', async () => {
    const cookie = await anonymous(v.drop, 1);
    expect(
      ((await put(v.drop, { quantity: 10 }, cookie).expect(200)).body as View)
        .lines[0].quantity,
    ).toBe(10);
    for (const body of [
      { quantity: 11 },
      { quantity: -1 },
      { quantity: 1.5 },
      { quantity: '2' },
      { quantity: 1, priceFils: 1 },
      {},
    ]) {
      await put(v.drop, body, cookie)
        .expect(400)
        .expect({ error: 'invalid_request' });
    }
    await put('not-a-uuid', { quantity: 1 }, cookie).expect(400);
    expect(
      ((await put(v.drop, { quantity: 0 }, cookie).expect(200)).body as View)
        .lines,
    ).toEqual([]);
    await put(v.drop, { quantity: 3 }, cookie).expect(200);
    expect(
      ((await del(v.drop, cookie).expect(200)).body as View).lines,
    ).toEqual([]);
  });

  it('refuses variants that are not for sale with one answer', async () => {
    for (const id of [v.out, v.gone, v.priced, randomUUID()]) {
      await put(id, { quantity: 1 })
        .expect(409)
        .expect({ error: 'unavailable' });
    }
  });

  it('caps warehouse-only lines at free stock without revealing it', async () => {
    const cookie = await anonymous(v.stock, 5);
    const res = await put(v.stock, { quantity: 6 }, cookie).expect(409);
    expect(res.body).toEqual({ error: 'quantity_unavailable' });
    await put(v.drop, { quantity: 10 }, cookie).expect(200);
  });

  it('limits a cart to 50 lines', async () => {
    let cookie = await anonymous(many[0], 1);
    for (const id of many.slice(1, 50)) {
      await put(id, { quantity: 1 }, cookie).expect(200);
    }
    await put(many[50], { quantity: 1 }, cookie)
      .expect(409)
      .expect({ error: 'cart_full' });
    await put(many[0], { quantity: 2 }, cookie).expect(200);
    cookie = cookie.trim();
    await del(many[1], cookie).expect(200);
    await put(many[50], { quantity: 1 }, cookie).expect(200);
  });

  it('follows current server prices and marks lines no longer for sale', async () => {
    const cookie = await anonymous(v.other, 2);
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 800, 'JOD', now(), $2)`,
      [v.other, staff],
    );
    await put(v.drop, { quantity: 1 }, cookie).expect(200);
    let body = (await view(cookie).expect(200)).body as View;
    expect(body.lines.find((l) => l.variantId === v.other)).toMatchObject({
      unitPriceFils: 800,
      lineTotalFils: 1600,
    });
    expect(body.subtotalFils).toBe(2100);
    await db.query(
      `UPDATE app.supplier_offers SET active = false WHERE variant_id = $1`,
      [v.other],
    );
    body = (await view(cookie).expect(200)).body as View;
    expect(body.lines.find((l) => l.variantId === v.other)).toMatchObject({
      purchasable: false,
      unitPriceFils: null,
      lineTotalFils: null,
    });
    expect(body).toMatchObject({ subtotalFils: 500, itemCount: 1 });
    await db.query(
      `UPDATE app.supplier_offers SET active = true WHERE variant_id = $1`,
      [v.other],
    );
  });

  it('ignores expired and unknown tokens and never adopts a client token', async () => {
    const cookie = await anonymous(v.drop, 1);
    const token = cookie.slice(CART.length + 1);
    await db.query(
      `UPDATE app.carts SET expires_at = now() - interval '1 minute' WHERE capability_hash = $1`,
      [createHash('sha256').update(token).digest()],
    );
    expect(((await view(cookie).expect(200)).body as View).lines).toEqual([]);
    const renewed = await put(v.stock, { quantity: 1 }, cookie).expect(200);
    expect(cookieFrom(renewed)).toBeDefined();
    expect((renewed.body as View).lines.map((l) => l.variantId)).toEqual([
      v.stock,
    ]);
    const forged = randomBytes(32).toString('base64url');
    const res = await put(v.drop, { quantity: 1 }, `${CART}=${forged}`).expect(
      200,
    );
    const issued = (cookieFrom(res) ?? '').split(';')[0].slice(CART.length + 1);
    expect(issued).not.toBe(forged);
    expect(issued).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const adopted = await db.query(
      'SELECT 1 FROM app.carts WHERE capability_hash = $1',
      [createHash('sha256').update(forged).digest()],
    );
    expect(adopted.rowCount).toBe(0);
  });

  it('merges an anonymous cart into the customer cart with the caps', async () => {
    const a = await customer();
    await put(v.drop, { quantity: 9 }, a.cookie).expect(200);
    await put(v.stock, { quantity: 3 }, a.cookie).expect(200);
    const anon = await anonymous(v.drop, 3);
    await put(v.stock, { quantity: 4 }, anon).expect(200);
    await put(v.other, { quantity: 1 }, anon).expect(200);
    const res = await view(`${a.cookie}; ${anon}`).expect(200);
    const cleared = cookieFrom(res) ?? '';
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/);
    const qty = Object.fromEntries(
      (res.body as View).lines.map((l) => [l.variantId, l.quantity]),
    );
    expect(qty).toEqual({ [v.drop]: 10, [v.stock]: 5, [v.other]: 1 });
    const left = await db.query(
      'SELECT 1 FROM app.carts WHERE capability_hash = $1',
      [
        createHash('sha256')
          .update(anon.slice(CART.length + 1))
          .digest(),
      ],
    );
    expect(left.rowCount).toBe(0);
    const b = await customer();
    expect(((await view(b.cookie).expect(200)).body as View).lines).toEqual([]);
    const again = await view(`${b.cookie}; ${anon}`).expect(200);
    expect((again.body as View).lines).toEqual([]);
  });

  it('keeps a signed-in cart on the user without a cart cookie', async () => {
    const a = await customer();
    const res = await put(v.drop, { quantity: 2 }, a.cookie).expect(200);
    expect(cookieFrom(res)).toBeUndefined();
    const rows = await db.query(
      'SELECT capability_hash IS NULL AS user_owned FROM app.carts WHERE user_id = $1',
      [a.id],
    );
    expect(rows.rows).toEqual([{ user_owned: true }]);
    await view(`${SESSION}=${randomBytes(32).toString('base64url')}`)
      .expect(200)
      .expect({
        currency: 'JOD',
        lines: [],
        subtotalFils: 0,
        itemCount: 0,
      });
  });

  it('requires the origin and JSON for changes', async () => {
    await request(app.getHttpServer())
      .put(`/cart/items/${v.drop}`)
      .set('Content-Type', 'application/json')
      .send('{"quantity":1}')
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/cart/items/${v.drop}`)
      .set('Origin', ORIGIN)
      .expect(415);
  });
});
