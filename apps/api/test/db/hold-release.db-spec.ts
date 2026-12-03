import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService } from '../../src/auth/session.service.js';
import { configureApp } from '../../src/configure-app.js';
import { PhoneIndex } from '../../src/crypto/phone.js';
import { HoldReleaseService } from '../../src/holds/hold-release.service.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';
import { verifyPayment } from './payment-fixture.js';

const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Json = {
  error?: string;
  order: {
    reference: string;
    holds: string;
    holdsUntil: string | null;
    paymentStatus: string;
  };
};

describe('release of expired stock holds (db)', () => {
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
  let sweeper: HoldReleaseService;
  let sessions: SessionService;
  let phones: PhoneIndex;
  let admin = '';
  let product = '';
  let location = '';
  let finance = '';
  let counter = 0;
  const staffIds: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const num = async (sql: string, params: unknown[] = []) =>
    Number((await db.query<{ n: string }>(sql, params)).rows[0].n);

  const stocked = async (onHand = 50, price = 600) => {
    counter += 1;
    const n = counter;
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'WAREHOUSE', '{}', now()) RETURNING id`,
      [product, `HR-${t}-${n}`.toUpperCase()],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'KWD', now() - interval '1 day', $3)`,
      [id, price, admin],
    );
    const inventory = await one(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [id, location],
    );
    await db.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
      [inventory, `hr-${t}-${n}`, onHand, admin],
    );
    return { id, inventory };
  };

  const customer = async () => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
    );
    const phone = `+9655${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
    const index = phones.index(phone);
    await db.query(
      `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, $4, now())`,
      [id, randomBytes(40), index.index, index.keyVersion],
    );
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
      [id, createHash('sha256').update(token).digest()],
    );
    return { id, phone, cookie: `${CUSTOMER}=${token}` };
  };

  const place = async (
    who: { id: string; cookie: string },
    lines: { id: string; quantity: number }[],
  ) => {
    const cart = await one(
      `INSERT INTO app.carts (user_id, updated_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET updated_at = now() RETURNING id`,
      [who.id],
    );
    for (const l of lines) {
      await db.query(
        'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, $3, now())',
        [cart, l.id, l.quantity],
      );
    }
    const res = await request(app.getHttpServer())
      .post('/checkout')
      .set('Cookie', who.cookie)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify({
          checkoutKey: randomBytes(12).toString('hex'),
          deliveryMethod: 'PICKUP',
          consent: true,
        }),
      )
      .expect(201);
    return (res.body as Json).order.reference;
  };

  type Order = {
    reference: string;
    who: Awaited<ReturnType<typeof customer>>;
    inventory: string;
  };
  const order = async (quantity = 2): Promise<Order> => {
    const v = await stocked();
    const who = await customer();
    const reference = await place(who, [{ id: v.id, quantity }]);
    return { reference, who, inventory: v.inventory };
  };

  const expiry = async (reference: string) =>
    (
      await db.query<{ at: Date }>(
        `SELECT min(r.expires_at) AS at FROM app.stock_reservations r
           JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
           JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1`,
        [reference],
      )
    ).rows[0].at;
  const holding = (reference: string) =>
    num(
      `SELECT count(*) AS n FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
         JOIN app.orders o ON o.id = a.order_id
        WHERE o.reference = $1 AND r.status IN ('ACTIVE', 'EXTENDED')`,
      [reference],
    );
  const reserved = (inventory: string) =>
    num('SELECT reserved AS n FROM app.inventory WHERE id = $1', [inventory]);
  const sweep = async (at: Date) =>
    (await sweeper.releaseDue(at)).map((r) => r.orderId);
  const orderId = (reference: string) =>
    one('SELECT id FROM app.orders WHERE reference = $1', [reference]);
  const pay = async (reference: string, amount: number) => {
    await db.query('BEGIN');
    try {
      await verifyPayment(db, await orderId(reference), amount);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  };
  const mark = (reference: string, phone: string) =>
    request(app.getHttpServer())
      .post(`/staff/finance/orders/${reference}/message-receipt`)
      .set('Cookie', finance)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ senderPhone: phone }))
      .expect(201);
  const confirmedAt = (reference: string, at: Date, matched = true) =>
    db.query(
      `UPDATE app.message_receipt_confirmations SET confirmed_at = $2
        WHERE sender_phone_matched = $3 AND order_id = (SELECT id FROM app.orders WHERE reference = $1)`,
      [reference, at, matched],
    );
  const paymentPolicy = async (minutes: number) => {
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [admin]);
    await db.query(
      `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.payment_policies), $1, clock_timestamp() - interval '1 minute', $2)`,
      [minutes, admin],
    );
  };

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    admin = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [admin]);
    await db.query(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.order_policies), 15, 30, 2, 50, clock_timestamp() - interval '1 minute', $1)`,
      [admin],
    );
    await paymentPolicy(420);
    const category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`hr-c-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `hr-p-${t}`],
    );
    const warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'synthetic', '+10000000', 'w@example.invalid', 'ACTIVE', now()) RETURNING id`,
      [`HR${t}`.toUpperCase()],
    );
    location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [warehouse],
    );
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest as unknown as INestApplication<App>;
    sweeper = moduleRef.get(HoldReleaseService);
    sessions = moduleRef.get(SessionService);
    phones = moduleRef.get(PhoneIndex);
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, 'FINANCE') RETURNING id`,
      [`hr_fin_${t}`],
    );
    staffIds.push(id);
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [id, role, admin],
    );
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [id, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: id,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    finance = `${STAFF}=${issued.token}`;
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    await db.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      staffIds,
    ]);
    await db.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [staffIds],
    );
    await db.query('DELETE FROM app.user_roles WHERE user_id = ANY($1)', [
      staffIds,
    ]);
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`hr_fin_${t}`]);
    await app.close();
    await db.end();
  });

  it('takes the 15 minutes from the order policy and releases at that moment, not before', async () => {
    const o = await order();
    const at = await expiry(o.reference);
    const created = await db.query<{ minutes: number }>(
      `SELECT extract(epoch FROM (r.expires_at - r.created_at)) / 60 AS minutes FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id JOIN app.orders x ON x.id = a.order_id WHERE x.reference = $1`,
      [o.reference],
    );
    expect(Math.round(Number(created.rows[0].minutes))).toBe(15);
    expect(await reserved(o.inventory)).toBe(2);
    expect(await sweep(new Date(at.getTime() - 1000))).not.toContain(
      await orderId(o.reference),
    );
    expect(await holding(o.reference)).toBe(1);
    const released = await sweeper.releaseDue(at);
    const mine = released.filter((r) => r.reason === 'no_message');
    expect(mine.map((r) => r.orderId)).toContain(await orderId(o.reference));
    expect(await holding(o.reference)).toBe(0);
    expect(await reserved(o.inventory)).toBe(0);
    expect(
      await num(
        `SELECT count(*) AS n FROM app.stock_movements m JOIN app.inventory i ON i.id = m.inventory_id WHERE i.id = $1 AND m.reason = 'RELEASE'`,
        [o.inventory],
      ),
    ).toBe(1);
    expect(
      await num(
        `SELECT count(*) AS n FROM app.fulfillment_allocations a JOIN app.orders x ON x.id = a.order_id WHERE x.reference = $1 AND a.state = 'CANCELLED'`,
        [o.reference],
      ),
    ).toBe(1);
    const audit = await db.query<{
      actor_kind: string;
      actor_id: string | null;
      details: { reason: string };
    }>(
      `SELECT actor_kind::text, actor_id, details FROM app.audit_logs WHERE entity_id = $1 AND action = 'hold.released'`,
      [await orderId(o.reference)],
    );
    expect(audit.rows).toEqual([
      {
        actor_kind: 'SERVICE',
        actor_id: null,
        details: { reason: 'no_message' },
      },
    ]);
    expect(await sweep(new Date(at.getTime() + HOUR))).not.toContain(
      await orderId(o.reference),
    );
    expect(
      await num(
        `SELECT count(*) AS n FROM app.stock_movements WHERE inventory_id = $1 AND reason = 'RELEASE'`,
        [o.inventory],
      ),
    ).toBe(1);
    const view = (
      await request(app.getHttpServer())
        .get(`/orders/${o.reference}`)
        .set('Cookie', o.who.cookie)
        .expect(200)
    ).body as Json;
    expect(view.order).toMatchObject({
      holds: 'RELEASED',
      holdsUntil: null,
      status: 'OPEN',
    });
  });

  it('keeps the hold when Finance marked the message at 14 minutes and releases a mark at 16', async () => {
    const early = await order();
    await mark(early.reference, early.who.phone);
    const at = await expiry(early.reference);
    await confirmedAt(early.reference, new Date(at.getTime() - MINUTE));
    expect(await sweep(new Date(at.getTime() + 30 * 24 * HOUR))).not.toContain(
      await orderId(early.reference),
    );
    expect(await holding(early.reference)).toBe(1);
    expect(await reserved(early.inventory)).toBe(2);

    const late = await order();
    await mark(late.reference, late.who.phone);
    const lateAt = await expiry(late.reference);
    await confirmedAt(late.reference, new Date(lateAt.getTime() + MINUTE));
    expect(await sweep(lateAt)).toContain(await orderId(late.reference));
    expect(await holding(late.reference)).toBe(0);
    expect(await reserved(late.inventory)).toBe(0);

    const wrong = await order();
    await mark(wrong.reference, '+96555999999');
    const wrongAt = await expiry(wrong.reference);
    expect(await sweep(wrongAt)).toContain(await orderId(wrong.reference));
    expect(await holding(wrong.reference)).toBe(0);

    const none = await order();
    const noneAt = await expiry(none.reference);
    expect(await sweep(new Date(noneAt.getTime() - 1000))).not.toContain(
      await orderId(none.reference),
    );
    expect(await sweep(noneAt)).toContain(await orderId(none.reference));
  });

  it('keeps the hold after a correct payment until Sales acts', async () => {
    const exact = await order();
    await mark(exact.reference, exact.who.phone);
    await pay(exact.reference, 1200);
    const over = await order();
    await mark(over.reference, over.who.phone);
    await pay(over.reference, 2000);
    const far = new Date(
      (await expiry(exact.reference)).getTime() + 30 * 24 * HOUR,
    );
    const released = await sweep(far);
    expect(released).not.toContain(await orderId(exact.reference));
    expect(released).not.toContain(await orderId(over.reference));
    expect(await reserved(exact.inventory)).toBe(2);
    expect(await reserved(over.inventory)).toBe(2);
    expect(await holding(exact.reference)).toBe(1);
  });

  it('keeps a marked but unpaid order and an order Finance is resolving', async () => {
    const marked = await order();
    await mark(marked.reference, marked.who.phone);
    const claimed = await order();
    await db.query(
      `UPDATE app.orders SET payment_status = 'CUSTOMER_CLAIMED_TRANSFER' WHERE reference = $1`,
      [claimed.reference],
    );
    const far = new Date(
      (await expiry(marked.reference)).getTime() + 30 * 24 * HOUR,
    );
    const released = await sweep(far);
    expect(released).not.toContain(await orderId(marked.reference));
    expect(released).not.toContain(await orderId(claimed.reference));
    expect(await holding(marked.reference)).toBe(1);
    expect(await holding(claimed.reference)).toBe(1);
  });

  it('keeps an underpaid order for 7 hours from the mismatch, then releases it', async () => {
    const o = await order();
    await mark(o.reference, o.who.phone);
    await pay(o.reference, 600);
    const id = await orderId(o.reference);
    const mismatch = await db.query<{ at: Date; kind: string }>(
      `SELECT created_at AS at, kind::text FROM app.payment_mismatches WHERE order_id = $1`,
      [id],
    );
    expect(mismatch.rows[0].kind).toBe('UNDERPAID');
    const base = mismatch.rows[0].at.getTime();
    expect(
      (
        await db.query<{ s: string }>(
          `SELECT payment_status::text AS s FROM app.orders WHERE id = $1`,
          [id],
        )
      ).rows[0].s,
    ).toBe('UNDERPAID');
    expect(await sweep(new Date(base + HOUR))).not.toContain(id);
    expect(await sweep(new Date(base + 7 * HOUR - 1000))).not.toContain(id);
    expect(await holding(o.reference)).toBe(1);
    const released = await sweeper.releaseDue(new Date(base + 7 * HOUR));
    expect(released.filter((r) => r.orderId === id)).toEqual([
      expect.objectContaining({ reason: 'underpaid_window' }),
    ]);
    expect(await holding(o.reference)).toBe(0);
    expect(await reserved(o.inventory)).toBe(0);
    const audit = await db.query<{ details: { reason: string } }>(
      `SELECT details FROM app.audit_logs WHERE entity_id = $1 AND action = 'hold.released'`,
      [id],
    );
    expect(audit.rows[0].details.reason).toBe('underpaid_window');
  });

  it('counts the window from the first mismatch and from the policy in force at that time', async () => {
    const o = await order();
    await pay(o.reference, 300);
    const id = await orderId(o.reference);
    const first = (
      await db.query<{ at: Date }>(
        `SELECT created_at AS at FROM app.payment_mismatches WHERE order_id = $1`,
        [id],
      )
    ).rows[0].at.getTime();
    await pay(o.reference, 300);
    await db.query(
      `UPDATE app.payment_mismatches SET created_at = $2 WHERE order_id = $1 AND created_at > $3`,
      [id, new Date(first + HOUR), new Date(first)],
    );
    expect(
      await num(
        'SELECT count(*) AS n FROM app.payment_mismatches WHERE order_id = $1',
        [id],
      ),
    ).toBe(2);
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [admin]);
    const soon = await one(
      `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.payment_policies), 1, clock_timestamp() + interval '1 day', $1) RETURNING id`,
      [admin],
    );
    try {
      expect(await sweep(new Date(first + 7 * HOUR - 1000))).not.toContain(id);
      expect(await sweep(new Date(first + 7 * HOUR))).toContain(id);
    } finally {
      await db.query('DELETE FROM app.payment_policies WHERE id = $1', [soon]);
    }
  });

  it('keeps an underpaid order that Finance settles within the window', async () => {
    const o = await order();
    await mark(o.reference, o.who.phone);
    await pay(o.reference, 600);
    const id = await orderId(o.reference);
    const base = (
      await db.query<{ at: Date }>(
        `SELECT created_at AS at FROM app.payment_mismatches WHERE order_id = $1`,
        [id],
      )
    ).rows[0].at.getTime();
    await pay(o.reference, 600);
    expect(
      (
        await db.query<{ s: string }>(
          `SELECT payment_status::text AS s FROM app.orders WHERE id = $1`,
          [id],
        )
      ).rows[0].s,
    ).toBe('PAID_VERIFIED');
    expect(await sweep(new Date(base + 10 * HOUR))).not.toContain(id);
    expect(await reserved(o.inventory)).toBe(2);
  });

  it('takes the window from the payment policy in force', async () => {
    await paymentPolicy(60);
    const o = await order();
    await pay(o.reference, 600);
    const id = await orderId(o.reference);
    const base = (
      await db.query<{ at: Date }>(
        `SELECT created_at AS at FROM app.payment_mismatches WHERE order_id = $1`,
        [id],
      )
    ).rows[0].at.getTime();
    expect(await sweep(new Date(base + 59 * MINUTE))).not.toContain(id);
    expect(await sweep(new Date(base + 60 * MINUTE))).toContain(id);
    await paymentPolicy(420);
  });

  const dropVariant = async () => {
    counter += 1;
    const n = counter;
    const drop = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'DROPSHIPPING', '{}', now()) RETURNING id`,
      [product, `HD-${t}-${n}`.toUpperCase()],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 500, 'KWD', now() - interval '1 day', $2)`,
      [drop, admin],
    );
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`HRS${t}${n}`.toUpperCase()],
    );
    const offer = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
      [supplier, drop, `XH-${t}-${n}`],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offer, `obs-${offer}`, admin],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'KWD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offer, admin],
    );
    return drop;
  };

  it('releases only the warehouse hold of a mixed order', async () => {
    const v = await stocked();
    const drop = await dropVariant();
    const who = await customer();
    const reference = await place(who, [
      { id: v.id, quantity: 1 },
      { id: drop, quantity: 1 },
    ]);
    const at = await expiry(reference);
    expect(await sweep(at)).toContain(await orderId(reference));
    expect(await reserved(v.inventory)).toBe(0);
    const states = await db.query<{ source_type: string; state: string }>(
      `SELECT a.source_type::text, a.state::text FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1 ORDER BY a.source_type`,
      [reference],
    );
    expect(states.rows).toEqual([
      { source_type: 'WAREHOUSE', state: 'CANCELLED' },
      { source_type: 'SUPPLIER', state: 'ACTIVE' },
    ]);
  });

  it('leaves orders that are no longer open to the process that closed them', async () => {
    const o = await order();
    await db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE reference = $1`,
      [o.reference],
    );
    const at = await expiry(o.reference);
    expect(await sweep(new Date(at.getTime() + 30 * 24 * HOUR))).not.toContain(
      await orderId(o.reference),
    );
    expect(await holding(o.reference)).toBe(1);
  });

  it('releases each hold once when two sweeps run together', async () => {
    const orders: Order[] = [];
    for (let i = 0; i < 6; i += 1) {
      orders.push(await order());
    }
    const at = new Date(
      Math.max(
        ...(await Promise.all(orders.map((o) => expiry(o.reference)))).map(
          (d) => d.getTime(),
        ),
      ),
    );
    const [a, b] = await Promise.all([
      sweeper.releaseDue(at),
      sweeper.releaseDue(at),
    ]);
    const ids = await Promise.all(orders.map((o) => orderId(o.reference)));
    const all = [...a, ...b]
      .map((r) => r.orderId)
      .filter((id) => ids.includes(id));
    expect(all.sort()).toEqual([...ids].sort());
    for (const o of orders) {
      expect(await reserved(o.inventory)).toBe(0);
      expect(
        await num(
          `SELECT count(*) AS n FROM app.stock_movements WHERE inventory_id = $1 AND reason = 'RELEASE'`,
          [o.inventory],
        ),
      ).toBe(1);
    }
  });

  it('tells the customer whether the holds are active, released or absent', async () => {
    const v = await stocked();
    const who = await customer();
    const reference = await place(who, [{ id: v.id, quantity: 1 }]);
    const view = async (ref: string, cookie: string) =>
      (
        (
          await request(app.getHttpServer())
            .get(`/orders/${ref}`)
            .set('Cookie', cookie)
            .expect(200)
        ).body as Json
      ).order;
    const active = await view(reference, who.cookie);
    expect(active.holds).toBe('ACTIVE');
    expect(active.holdsUntil).toBe((await expiry(reference)).toISOString());
    await sweep(await expiry(reference));
    expect(await view(reference, who.cookie)).toMatchObject({
      holds: 'RELEASED',
      holdsUntil: null,
    });
    const dropOnly = await customer();
    const supplierOrder = await place(dropOnly, [
      { id: await dropVariant(), quantity: 1 },
    ]);
    expect(await view(supplierOrder, dropOnly.cookie)).toMatchObject({
      holds: 'NONE',
      holdsUntil: null,
    });
  });
});
