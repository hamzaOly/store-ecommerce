import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { ALERT_CONFIG, MAILER, type Mail } from '../../src/notify/mailer.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const SESSION = '__Host-store_session';
const FEE = 'world-2026-12-29';
const ADDRESS = {
  country: 'DE',
  city: 'Synthetic city',
  street: 'Synthetic street 99',
  building: '12',
};

type Order = {
  reference: string;
  status: string;
  paymentStatus: string;
  communicationStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  holdsUntil: string | null;
  items: {
    variantId: string;
    sku: string;
    quantity: number;
    unitPriceFils: number;
    lineTotalFils: number;
  }[];
};
type Body = { order: Order; error?: string; reason?: string };

describe('checkout API (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const t = randomBytes(4).toString('hex');
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let app: INestApplication<App>;
  let staff = '';
  let category = '';
  let product = '';
  let warehouse = '';
  let location = '';
  let supplier = '';
  let counter = 0;
  const mail = {
    sent: [] as Mail[],
    mode: 'ok' as 'ok' | 'fail' | 'hang',
  };
  const alertTo = 'finance@example.invalid';

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const num = async (sql: string, params: unknown[] = []) =>
    Number((await db.query<{ n: string }>(sql, params)).rows[0].n);

  const variant = async (
    mode: string,
    price: number,
    onHand = 0,
    withOffer = false,
    inProduct = product,
  ) => {
    counter += 1;
    const sku = `CK-${t}-${counter}`.toUpperCase();
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, '{"size": "L"}', now()) RETURNING id`,
      [inProduct, sku, mode],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'JOD', now() - interval '1 day', $3)`,
      [id, price, staff],
    );
    let inventory = '';
    if (mode !== 'DROPSHIPPING') {
      inventory = await one(
        'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
        [id, location],
      );
      if (onHand > 0) {
        await db.query(
          `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
          [inventory, `ck-${t}-${counter}`, onHand, staff],
        );
      }
    }
    if (withOffer) {
      const offer = await one(
        `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
        [supplier, id, `X-${t}-${counter}`],
      );
      await db.query(
        `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
        [offer, `obs-${offer}`, staff],
      );
      await db.query(
        `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
        [offer, staff],
      );
    }
    return { id, sku, inventory };
  };

  const customer = async (verified = true) => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
    );
    if (verified) {
      await db.query(
        `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now())`,
        [id, randomBytes(40), randomBytes(32)],
      );
    }
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
      [id, createHash('sha256').update(token).digest()],
    );
    return { id, cookie: `${SESSION}=${token}` };
  };

  const fill = async (
    who: { id: string },
    lines: { id: string; quantity: number }[],
  ) => {
    const cart = await one(
      `INSERT INTO app.carts (user_id, updated_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET updated_at = now() RETURNING id`,
      [who.id],
    );
    await db.query('DELETE FROM app.cart_items WHERE cart_id = $1', [cart]);
    for (const l of lines) {
      await db.query(
        `INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, $3, now())`,
        [cart, l.id, l.quantity],
      );
    }
  };

  const post = (
    body: unknown,
    cookie?: string,
    origin: string | null = ORIGIN,
  ) => {
    const req = request(app.getHttpServer()).post('/checkout');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    if (origin !== null) {
      req.set('Origin', origin);
    }
    return req
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(body));
  };
  const pickup = (extra: object = {}) => ({
    checkoutKey: randomBytes(12).toString('hex'),
    deliveryMethod: 'PICKUP',
    consent: true,
    ...extra,
  });
  const reserved = async (inventory: string) =>
    num('SELECT reserved AS n FROM app.inventory WHERE id = $1', [inventory]);
  const orders = (who: { id: string }) =>
    num('SELECT count(*) AS n FROM app.orders WHERE user_id = $1', [who.id]);
  const cartLines = (who: { id: string }) =>
    num(
      'SELECT count(*) AS n FROM app.cart_items WHERE cart_id IN (SELECT id FROM app.carts WHERE user_id = $1)',
      [who.id],
    );
  const policy = async (maxOpen: number) => {
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [staff]);
    await db.query(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.order_policies), 60, 30, 2, $1, clock_timestamp() - interval '1 minute', $2)`,
      [maxOpen, staff],
    );
  };

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    staff = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [staff]);
    category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'صنف', 'Category', now()) RETURNING id`,
      [`ck-c-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'منتج', 'Product', '', '', now()) RETURNING id`,
      [category, `ck-p-${t}`],
    );
    warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'synthetic', '+10000000', 'w@example.invalid', 'ACTIVE', now()) RETURNING id`,
      [`CK${t}`.toUpperCase()],
    );
    location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [warehouse],
    );
    supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`CKS${t}`.toUpperCase()],
    );
    await policy(2);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .overrideProvider(MAILER)
      .useValue({
        send: (m: Mail) => {
          if (mail.mode === 'fail') {
            return Promise.reject(new Error('mail down'));
          }
          if (mail.mode === 'hang') {
            return new Promise<void>(() => undefined);
          }
          mail.sent.push(m);
          return Promise.resolve();
        },
      })
      .overrideProvider(ALERT_CONFIG)
      .useValue({ to: alertTo, from: 'store@example.invalid' })
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest;
  });

  afterAll(async () => {
    await policy(50);
    await app.close();
    await db.end();
    if (previousOrigins === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = previousOrigins;
    }
  });

  it('creates an order and its holds from the server cart and clears the cart', async () => {
    const stocked = await variant('WAREHOUSE', 1250, 5);
    const other = await variant('WAREHOUSE', 500, 10);
    const who = await customer();
    await fill(who, [
      { id: stocked.id, quantity: 3 },
      { id: other.id, quantity: 2 },
    ]);
    const res = await post(pickup(), who.cookie).expect(201);
    const order = (res.body as Body).order;
    expect(order.reference).toMatch(
      /^ST-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    );
    expect(order).toMatchObject({
      status: 'OPEN',
      communicationStatus: 'ORDER_CREATED',
      paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
      fulfillmentStatus: 'WAITING_FINANCE',
      deliveryMethod: 'PICKUP',
      productsTotalFils: 3 * 1250 + 2 * 500,
      currency: 'JOD',
    });
    expect(order.items.map((i) => i.variantId)).toEqual([stocked.id, other.id]);
    expect(order.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variantId: stocked.id,
          sku: stocked.sku,
          attributes: { size: 'L' },
          quantity: 3,
          unitPriceFils: 1250,
          lineTotalFils: 3750,
        }),
        expect.objectContaining({
          variantId: other.id,
          quantity: 2,
          unitPriceFils: 500,
        }),
      ]),
    );
    expect(new Date(order.holdsUntil ?? '').getTime()).toBeGreaterThan(
      Date.now(),
    );
    expect(Object.keys(order)).not.toContain('id');
    expect(JSON.stringify(res.body)).not.toMatch(/ciphertext|userId|phone/i);
    expect(await reserved(stocked.inventory)).toBe(3);
    expect(await reserved(other.inventory)).toBe(2);
    expect(await cartLines(who)).toBe(0);
    expect(
      await num(
        `SELECT count(*) AS n FROM app.audit_logs WHERE actor_id = $1 AND entity_type = 'order' AND action = 'create'`,
        [who.id],
      ),
    ).toBe(1);
    const version = await db.query<{
      consented_at: Date | null;
      address_ciphertext: Buffer | null;
      total: string;
    }>(
      `SELECT v.consented_at, v.address_ciphertext, v.products_total_fils::text AS total FROM app.order_versions v JOIN app.orders o ON o.id = v.order_id WHERE o.reference = $1`,
      [order.reference],
    );
    expect(version.rows[0].consented_at).not.toBeNull();
    expect(version.rows[0].address_ciphertext).toBeNull();
    expect(version.rows[0].total).toBe('4750');
  });

  it('alerts Finance in the background with the order number, total and time left', async () => {
    mail.mode = 'ok';
    const before = mail.sent.length;
    const stocked = await variant('WAREHOUSE', 1250, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 2 }]);
    const res = await post(pickup(), who.cookie).expect(201);
    const reference = (res.body as Body).order.reference;
    for (let i = 0; i < 50 && mail.sent.length === before; i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(mail.sent).toHaveLength(before + 1);
    const sent = mail.sent[before];
    expect(sent.to).toBe(alertTo);
    expect(sent.subject).toBe(`New order ${reference} - 2.500 JOD`);
    expect(sent.text).toContain(`Order: ${reference}`);
    expect(sent.text).toContain('Total: 2.500 JOD');
    expect(sent.text).toMatch(
      /Time left before the hold is released: (59|60) min/,
    );
    expect(sent.text).not.toMatch(/phone|address|Synthetic/i);
  });

  it('sends no alert for a replay or a refused checkout', async () => {
    mail.mode = 'ok';
    const stocked = await variant('WAREHOUSE', 900, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 1 }]);
    const body = pickup();
    await post(body, who.cookie).expect(201);
    await new Promise((r) => setTimeout(r, 100));
    const count = mail.sent.length;
    await post(body, who.cookie).expect(200);
    await post(pickup(), who.cookie).expect(409);
    await post(pickup({ consent: false }), who.cookie).expect(400);
    await new Promise((r) => setTimeout(r, 150));
    expect(mail.sent).toHaveLength(count);
  });

  it('never lets a failing or hanging mail server block an order', async () => {
    for (const mode of ['fail', 'hang'] as const) {
      mail.mode = mode;
      const stocked = await variant('WAREHOUSE', 900, 5);
      const who = await customer();
      await fill(who, [{ id: stocked.id, quantity: 1 }]);
      const started = Date.now();
      const res = await post(pickup(), who.cookie).expect(201);
      expect(Date.now() - started).toBeLessThan(2000);
      expect(await orders(who)).toBe(1);
      expect(await reserved(stocked.inventory)).toBe(1);
      expect((res.body as Body).order.reference).toMatch(/^ST-/);
    }
    mail.mode = 'ok';
  });

  it('ignores client money and status and refuses unknown fields', async () => {
    const stocked = await variant('WAREHOUSE', 1250, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 1 }]);
    for (const extra of [
      { totalFils: 1 },
      { priceFils: 1 },
      { items: [{ variantId: stocked.id, quantity: 1 }] },
      { status: 'PAID_VERIFIED' },
      { userId: who.id },
    ]) {
      const res = await post(pickup(extra), who.cookie).expect(400);
      expect((res.body as Body).error).toBe('invalid_request');
    }
    expect(await orders(who)).toBe(0);
    expect(await reserved(stocked.inventory)).toBe(0);
    expect(await cartLines(who)).toBe(1);
  });

  it('snapshots the price in force at checkout, not the one at cart time', async () => {
    const stocked = await variant('WAREHOUSE', 1000, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 2 }]);
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 1400, 'JOD', now() - interval '1 second', $2)`,
      [stocked.id, staff],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 9000, 'JOD', now() + interval '1 day', $2)`,
      [stocked.id, staff],
    );
    const res = await post(pickup(), who.cookie).expect(201);
    expect((res.body as Body).order.productsTotalFils).toBe(2800);
    expect((res.body as Body).order.items[0].unitPriceFils).toBe(1400);
  });

  it('replays the same key and refuses a different delivery choice under it', async () => {
    const stocked = await variant('WAREHOUSE', 900, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 2 }]);
    const body = pickup();
    const first = await post(body, who.cookie).expect(201);
    const again = await post(body, who.cookie).expect(200);
    expect((again.body as Body).order.reference).toBe(
      (first.body as Body).order.reference,
    );
    expect(await orders(who)).toBe(1);
    expect(await reserved(stocked.inventory)).toBe(2);
    const clash = await post(
      {
        ...body,
        deliveryMethod: 'DELIVERY',
        feeNoticeVersion: FEE,
        address: ADDRESS,
      },
      who.cookie,
    ).expect(409);
    expect((clash.body as Body).reason).toBe('checkout_key_conflict');
  });

  it('turns concurrent requests with one key into one order', async () => {
    const stocked = await variant('WAREHOUSE', 900, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 2 }]);
    const body = pickup();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => post(body, who.cookie)),
    );
    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 200, 200, 200, 201]);
    expect(
      new Set(results.map((r) => (r.body as Body).order.reference)).size,
    ).toBe(1);
    expect(await orders(who)).toBe(1);
    expect(await reserved(stocked.inventory)).toBe(2);
  });

  it('stores a delivery address encrypted with the fee notice version and never returns it', async () => {
    const stocked = await variant('WAREHOUSE', 900, 5);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 1 }]);
    const res = await post(
      pickup({
        deliveryMethod: 'DELIVERY',
        feeNoticeVersion: FEE,
        address: ADDRESS,
      }),
      who.cookie,
    ).expect(201);
    expect((res.body as Body).order.deliveryMethod).toBe('DELIVERY');
    expect(JSON.stringify(res.body)).not.toContain('Synthetic');
    const row = await db.query<{
      address_ciphertext: Buffer;
      address_key_version: number;
      delivery_fee_notice_version: string;
    }>(
      `SELECT v.address_ciphertext, v.address_key_version, v.delivery_fee_notice_version FROM app.order_versions v JOIN app.orders o ON o.id = v.order_id WHERE o.reference = $1`,
      [(res.body as Body).order.reference],
    );
    expect(row.rows[0].delivery_fee_notice_version).toBe(FEE);
    expect(row.rows[0].address_key_version).toBeGreaterThan(0);
    expect(
      row.rows[0].address_ciphertext.includes(Buffer.from('Synthetic')),
    ).toBe(false);
  });

  it('checks the delivery inputs', async () => {
    const stocked = await variant('WAREHOUSE', 900, 9);
    const who = await customer();
    await fill(who, [{ id: stocked.id, quantity: 1 }]);
    const delivery = { deliveryMethod: 'DELIVERY', feeNoticeVersion: FEE };
    await post(pickup({ ...delivery }), who.cookie).expect(400);
    await post(
      pickup({ ...delivery, address: { ...ADDRESS, city: '' } }),
      who.cookie,
    ).expect(400);
    await post(
      pickup({ ...delivery, address: { ...ADDRESS, country: 'x' } }),
      who.cookie,
    ).expect(400);
    await post(pickup({ address: ADDRESS }), who.cookie).expect(400);
    const old = await post(
      pickup({ ...delivery, feeNoticeVersion: 'older', address: ADDRESS }),
      who.cookie,
    ).expect(409);
    expect((old.body as Body).reason).toBe('fee_notice_outdated');
    await post(pickup({ consent: false }), who.cookie).expect(400);
    await post({ deliveryMethod: 'PICKUP', consent: true }, who.cookie).expect(
      400,
    );
    expect(await orders(who)).toBe(0);
    expect(await reserved(stocked.inventory)).toBe(0);
  });

  it('refuses visitors, unverified phones and requests from another origin', async () => {
    const stocked = await variant('WAREHOUSE', 900, 5);
    const who = await customer();
    const bare = await customer(false);
    const unconfirmed = await customer(false);
    await db.query(
      `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version) VALUES ($1, $2, 1, $3, 1)`,
      [unconfirmed.id, randomBytes(40), randomBytes(32)],
    );
    await fill(unconfirmed, [{ id: stocked.id, quantity: 1 }]);
    await fill(who, [{ id: stocked.id, quantity: 1 }]);
    await fill(bare, [{ id: stocked.id, quantity: 1 }]);
    expect(((await post(pickup()).expect(401)).body as Body).error).toBe(
      'not_signed_in',
    );
    expect(
      ((await post(pickup(), bare.cookie).expect(403)).body as Body).error,
    ).toBe('phone_not_verified');
    expect(
      ((await post(pickup(), unconfirmed.cookie).expect(403)).body as Body)
        .error,
    ).toBe('phone_not_verified');
    await post(pickup(), who.cookie, 'https://evil.test').expect(403);
    await post(pickup(), who.cookie, null).expect(403);
    expect(await orders(who)).toBe(0);
    expect(await orders(bare)).toBe(0);
    expect(await reserved(stocked.inventory)).toBe(0);
  });

  it('refuses an empty cart', async () => {
    const who = await customer();
    expect(
      ((await post(pickup(), who.cookie).expect(409)).body as Body).reason,
    ).toBe('cart_empty');
    await fill(who, []);
    expect(
      ((await post(pickup(), who.cookie).expect(409)).body as Body).reason,
    ).toBe('cart_empty');
  });

  it('uses only the signed-in customer cart', async () => {
    const a = await variant('WAREHOUSE', 700, 5);
    const b = await variant('WAREHOUSE', 800, 5);
    const mine = await customer();
    const theirs = await customer();
    await fill(mine, [{ id: a.id, quantity: 1 }]);
    await fill(theirs, [{ id: b.id, quantity: 4 }]);
    const res = await post(pickup(), mine.cookie).expect(201);
    expect((res.body as Body).order.items.map((i) => i.variantId)).toEqual([
      a.id,
    ]);
    expect(await reserved(b.inventory)).toBe(0);
    expect(await cartLines(theirs)).toBe(1);
  });

  it('leaves everything untouched when a line is no longer sold', async () => {
    const gone = await variant('WAREHOUSE', 700, 5);
    const stays = await variant('WAREHOUSE', 800, 5);
    const who = await customer();
    await fill(who, [
      { id: stays.id, quantity: 1 },
      { id: gone.id, quantity: 1 },
    ]);
    await db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now() WHERE id = $1`,
      [gone.id],
    );
    const res = await post(pickup(), who.cookie).expect(409);
    expect((res.body as Body).reason).toBe('unavailable');
    expect(await orders(who)).toBe(0);
    expect(await reserved(stays.inventory)).toBe(0);
    expect(await cartLines(who)).toBe(2);
  });

  it('refuses lines of an archived product, an archived category or a quantity above the line limit', async () => {
    const hidden = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', 'ARCHIVED', now()) RETURNING id`,
      [category, `ck-h-${t}`],
    );
    const closed = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ARCHIVED', now()) RETURNING id`,
      [`ck-x-${t}`],
    );
    const inClosed = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [closed, `ck-y-${t}`],
    );
    const a = await variant('WAREHOUSE', 700, 5, false, hidden);
    const b = await variant('WAREHOUSE', 700, 5, false, inClosed);
    const c = await variant('WAREHOUSE', 700, 50);
    for (const [line, quantity] of [
      [a, 1],
      [b, 1],
      [c, 11],
    ] as const) {
      const who = await customer();
      await fill(who, [{ id: line.id, quantity }]);
      const res = await post(pickup(), who.cookie).expect(409);
      expect((res.body as Body).reason).toBe('unavailable');
      expect(await orders(who)).toBe(0);
      expect(await reserved(line.inventory)).toBe(0);
    }
  });

  it('answers insufficient stock and keeps the whole cart and stock intact', async () => {
    const first = await variant('WAREHOUSE', 700, 10);
    const scarce = await variant('WAREHOUSE', 800, 5);
    const rival = await customer();
    const who = await customer();
    await fill(rival, [{ id: scarce.id, quantity: 4 }]);
    await post(pickup(), rival.cookie).expect(201);
    await fill(who, [
      { id: first.id, quantity: 2 },
      { id: scarce.id, quantity: 3 },
    ]);
    const res = await post(pickup(), who.cookie).expect(409);
    expect((res.body as Body).reason).toBe('insufficient_stock');
    expect(await orders(who)).toBe(0);
    expect(await reserved(first.inventory)).toBe(0);
    expect(await reserved(scarce.inventory)).toBe(4);
    expect(await cartLines(who)).toBe(2);
  });

  it('never oversells when several customers take the last pieces', async () => {
    const scarce = await variant('WAREHOUSE', 800, 4);
    const people = await Promise.all(
      Array.from({ length: 7 }, () => customer()),
    );
    for (const p of people) {
      await fill(p, [{ id: scarce.id, quantity: 1 }]);
    }
    const results = await Promise.all(
      people.map((p) => post(pickup(), p.cookie)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await reserved(scarce.inventory)).toBe(4);
  });

  it('routes a dropshipping line to a supplier without reserving stock', async () => {
    const drop = await variant('DROPSHIPPING', 600, 0, true);
    const who = await customer();
    await fill(who, [{ id: drop.id, quantity: 3 }]);
    const res = await post(pickup(), who.cookie).expect(201);
    expect((res.body as Body).order.productsTotalFils).toBe(1800);
    expect((res.body as Body).order.holdsUntil).toBeNull();
    expect(
      await num(
        `SELECT count(*) AS n FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.user_id = $1 AND a.source_type = 'SUPPLIER'`,
        [who.id],
      ),
    ).toBe(1);
  });

  it('enforces the open order limit', async () => {
    const drop = await variant('DROPSHIPPING', 600, 0, true);
    const who = await customer();
    for (let i = 0; i < 2; i += 1) {
      await fill(who, [{ id: drop.id, quantity: 1 }]);
      await post(pickup(), who.cookie).expect(201);
    }
    await fill(who, [{ id: drop.id, quantity: 1 }]);
    const res = await post(pickup(), who.cookie).expect(409);
    expect((res.body as Body).reason).toBe('open_order_limit');
    expect(await orders(who)).toBe(2);
    expect(await cartLines(who)).toBe(1);
    await policy(50);
  });
});
