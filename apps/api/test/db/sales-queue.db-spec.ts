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
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';
import { verifyPayment } from './payment-fixture.js';

const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';

type Json = {
  error?: string;
  reason?: string;
  order: {
    reference: string;
    communicationStatus: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    items: unknown[];
  };
  financeWhatsappE164: string | null;
  items: {
    reference: string;
    communicationStatus?: string;
    paymentStatus?: string;
  }[];
  total: number;
  matched: boolean;
  communicationStatus: string;
  id: string;
  linkOpens: { count: number; lastOpenedAt: string | null };
  confirmations: { matched: boolean }[];
  salesLinkOpens: { count: number; lastOpenedAt: string | null };
  handedAt: string;
};

describe('Sales handoff and queue (db)', () => {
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
  let sessions: SessionService;
  let phones: PhoneIndex;
  let admin = '';
  let variant = '';
  const staff: Record<string, string> = {};
  const staffIds: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;

  const phoneNumber = () =>
    `+96279${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;

  const customer = async () => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
    );
    const phone = phoneNumber();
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

  const staffUser = async (family: string) => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [`sq_${family.slice(0, 3).toLowerCase()}_${t}`, family],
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
    return `${STAFF}=${issued.token}`;
  };

  const place = async (
    who: { id: string; cookie: string },
    delivery = false,
  ) => {
    const cart = await one(
      `INSERT INTO app.carts (user_id, updated_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET updated_at = now() RETURNING id`,
      [who.id],
    );
    await db.query(
      'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 2, now())',
      [cart, variant],
    );
    const res = await request(app.getHttpServer())
      .post('/checkout')
      .set('Cookie', who.cookie)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify({
          checkoutKey: randomBytes(12).toString('hex'),
          deliveryMethod: delivery ? 'DELIVERY' : 'PICKUP',
          consent: true,
          ...(delivery
            ? {
                feeNoticeVersion: 'world-2026-12-29',
                address: {
                  country: 'DE',
                  city: 'Synthetic city',
                  street: 'Synthetic street',
                  building: '2',
                },
              }
            : {}),
        }),
      )
      .expect(201);
    return (res.body as Json).order.reference;
  };

  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path);
    return cookie === undefined ? req : req.set('Cookie', cookie);
  };
  const post = (path: string, body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer())
      .post(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const receipt = (reference: string, senderPhone: unknown, cookie?: string) =>
    post(
      `/staff/finance/orders/${reference}/message-receipt`,
      { senderPhone },
      cookie ?? staff.finance,
    );

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    admin = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await db.query(`SELECT set_config('app.actor_id', $1, false)`, [admin]);
    await db.query(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.order_policies), 60, 30, 2, 50, clock_timestamp() - interval '1 minute', $1)`,
      [admin],
    );
    const category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`sq-c-${t}`],
    );
    const product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `sq-p-${t}`],
    );
    variant = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'DROPSHIPPING', '{}', now()) RETURNING id`,
      [product, `SQ-${t}`.toUpperCase()],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 600, 'JOD', now() - interval '1 day', $2)`,
      [variant, admin],
    );
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`SQS${t}`.toUpperCase()],
    );
    const offer = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
      [supplier, variant, `XQ-${t}`],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offer, `obs-${offer}`, admin],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offer, admin],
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
    sessions = moduleRef.get(SessionService);
    phones = moduleRef.get(PhoneIndex);
    for (const [who, family] of [
      ['finance', 'FINANCE'],
      ['owner', 'STORE_OWNER'],
      ['sales', 'SALES'],
      ['keeper', 'WAREHOUSE_OPERATIONS'],
    ] as const) {
      staff[who] = await staffUser(family);
    }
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
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`sq_%_${t}`]);
    await app.close();
    await db.end();
  });

  const pay = async (reference: string, amount = 1200) => {
    const row = await db.query<{ id: string }>(
      'SELECT id FROM app.orders WHERE reference = $1',
      [reference],
    );
    await db.query('BEGIN');
    try {
      await verifyPayment(db, row.rows[0].id, amount);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    return row.rows[0].id;
  };
  const count = async (sql: string, params: unknown[]) =>
    Number((await db.query<{ n: string }>(sql, params)).rows[0].n);

  it('keeps an unpaid order out of the Sales queue', async () => {
    const who = await customer();
    const reference = await place(who);
    const queue = (
      await get('/staff/sales/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    expect(queue.items.map((i) => i.reference)).not.toContain(reference);
    expect(
      (
        (await get(`/staff/sales/orders/${reference}`, staff.sales).expect(404))
          .body as Json
      ).error,
    ).toBe('not_found');
    await get('/staff/sales/orders/ST-0000-0000', staff.sales).expect(404);
    await get('/staff/sales/orders/nonsense', staff.sales).expect(404);
  });

  it('hands a paid order to Sales once, automatically', async () => {
    const who = await customer();
    const reference = await place(who);
    const id = await pay(reference);
    expect(
      await count(
        'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
        [id],
      ),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.outbox_events WHERE topic = 'sales.order_paid' AND aggregate_id = $1`,
        [id],
      ),
    ).toBe(1);
    const queue = (
      await get('/staff/sales/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    const row = queue.items.find((i) => i.reference === reference);
    expect(row).toMatchObject({
      paymentStatus: 'PAID_VERIFIED',
      fulfillmentStatus: 'SALES_REVIEW',
      productsTotalFils: 1200,
      currency: 'JOD',
      deliveryMethod: 'PICKUP',
    });
    const detail = (
      await get(`/staff/sales/orders/${reference}`, staff.sales).expect(200)
    ).body as Json;
    expect(detail.order.reference).toBe(reference);
    expect(detail.order.items).toHaveLength(1);
    expect(detail.salesLinkOpens).toEqual({ count: 0, lastOpenedAt: null });
    expect(Math.abs(Date.now() - Date.parse(detail.handedAt))).toBeLessThan(
      60_000,
    );
    expect(JSON.stringify(detail)).not.toContain(who.phone.slice(1));
    expect(JSON.stringify(queue)).not.toContain(who.phone.slice(1));
    const owner = await get(
      `/staff/sales/orders/${reference}`,
      staff.owner,
    ).expect(200);
    expect((owner.body as Json).order.reference).toBe(reference);
  });

  it('keeps Sales inside its scope', async () => {
    const who = await customer();
    const reference = await place(who);
    await pay(reference);
    await get('/staff/finance/orders', staff.sales).expect(403);
    await get(`/staff/finance/orders/${reference}`, staff.sales).expect(403);
    await receipt(reference, who.phone, staff.sales).expect(403);
    await post(`/staff/sales/orders/${reference}`, {}, staff.sales).expect(404);
    await get('/staff/sales/orders', staff.keeper).expect(403);
    await get(`/staff/sales/orders/${reference}`, staff.keeper).expect(403);
    await get('/staff/sales/orders').expect(401);
    await get('/staff/sales/orders', who.cookie).expect(401);
    const detail = (
      await get(`/staff/sales/orders/${reference}`, staff.sales).expect(200)
    ).body as Json;
    expect(detail.order.paymentStatus).toBe('PAID_VERIFIED');
  });

  it('filters, orders and pages the Sales queue', async () => {
    const a = await customer();
    const b = await customer();
    const first = await place(a);
    await pay(first);
    const second = await place(b);
    await pay(second);
    const all = (
      await get('/staff/sales/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    const refs = all.items.map((i) => i.reference);
    expect(refs.indexOf(second)).toBeLessThan(refs.indexOf(first));
    const review = (
      await get(
        '/staff/sales/orders?fulfillment=SALES_REVIEW&limit=100',
        staff.sales,
      ).expect(200)
    ).body as Json;
    expect(review.items.map((i) => i.reference)).toContain(first);
    const none = (
      await get(
        '/staff/sales/orders?fulfillment=DELIVERED&limit=100',
        staff.sales,
      ).expect(200)
    ).body as Json;
    expect(none.items.map((i) => i.reference)).not.toContain(first);
    const paged = (
      await get('/staff/sales/orders?limit=1', staff.sales).expect(200)
    ).body as Json;
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBeGreaterThanOrEqual(2);
    const next = (
      await get('/staff/sales/orders?limit=1&offset=1', staff.sales).expect(200)
    ).body as Json;
    expect(next.items[0].reference).not.toBe(paged.items[0].reference);
    for (const bad of [
      'limit=0',
      'limit=101',
      'limit=x',
      'offset=-1',
      'offset=1234567',
      'fulfillment=NOPE',
      'sort=asc',
    ]) {
      await get(`/staff/sales/orders?${bad}`, staff.sales).expect(400);
    }
  });

  it('prepares the Sales message for Finance only after payment', async () => {
    for (const [years, number] of [
      [20, '+962790000021'],
      [19, '+962790000022'],
    ] as const) {
      await db.query(
        `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by) VALUES ($1, '+962790000023', $2, now() - $3::int * interval '1 year', $4)`,
        [randomInt(1_000_000, 2_000_000_000), number, years, admin],
      );
    }
    const who = await customer();
    const reference = await place(who);
    const early = await get(
      `/staff/finance/orders/${reference}/sales-message`,
      staff.finance,
    ).expect(409);
    expect((early.body as Json).reason).toBe('not_paid');
    await get(
      '/staff/finance/orders/ST-0000-0000/sales-message',
      staff.finance,
    ).expect(404);
    await pay(reference);
    const res = (
      await get(
        `/staff/finance/orders/${reference}/sales-message`,
        staff.finance,
      ).expect(200)
    ).body as { toE164: string | null; text: string };
    const policy = await db.query<{ sales: string; finance: string }>(
      `SELECT sales_whatsapp_e164 AS sales, finance_whatsapp_e164 AS finance FROM app.contact_channel_policies WHERE active_from <= now() ORDER BY active_from DESC, version DESC LIMIT 1`,
    );
    expect(res.toE164).toBe(policy.rows[0].sales);
    expect(res.toE164).not.toBe(policy.rows[0].finance);
    expect(res.text).toContain(`Order: ${reference}`);
    expect(res.text).toContain('Total: 1.200 JOD (products only)');
    expect(res.text).toContain('Fulfilment: Pickup');
    expect(res.text).toContain(`- 2 x SQ-${t.toUpperCase()}`);
    expect(res.text).not.toContain(who.phone.slice(1));
    const delivered = await place(who, true);
    await pay(delivered);
    const dm = (
      await get(
        `/staff/finance/orders/${delivered}/sales-message`,
        staff.finance,
      ).expect(200)
    ).body as { text: string };
    expect(dm.text).toContain('Fulfilment: Delivery');
    expect(dm.text).not.toContain('Synthetic');
    await get(`/staff/finance/orders/${reference}/sales-message`).expect(401);
    await get(
      `/staff/finance/orders/${reference}/sales-message`,
      staff.keeper,
    ).expect(403);
  });

  it('records the optional Sales link open as a separate manual event', async () => {
    const who = await customer();
    const reference = await place(who);
    const early = await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
      staff.finance,
    ).expect(409);
    expect((early.body as Json).reason).toBe('not_paid');
    const id = await pay(reference);
    await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
      staff.sales,
    ).expect(403);
    await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
      staff.owner,
    ).expect(403);
    await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
    ).expect(401);
    await post(
      '/staff/finance/orders/ST-0000-0000/sales-link-opened',
      {},
      staff.finance,
    ).expect(404);
    await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
      staff.finance,
    ).expect(204);
    await post(
      `/staff/finance/orders/${reference}/sales-link-opened`,
      {},
      staff.finance,
    ).expect(204);
    const detail = (
      await get(`/staff/sales/orders/${reference}`, staff.sales).expect(200)
    ).body as Json;
    expect(detail.salesLinkOpens.count).toBe(2);
    expect(detail.salesLinkOpens.lastOpenedAt).not.toBeNull();
    expect(detail.order.fulfillmentStatus).toBe('SALES_REVIEW');
    expect(
      await count(
        'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
        [id],
      ),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'sales_link_opened'`,
        [id],
      ),
    ).toBe(2);
  });
});
