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
import {
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
} from '../../src/ratelimit/rate-limits.js';
import {
  MemoryRateLimitStore,
  RELAXED_LIMITS,
} from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';

type Json = {
  error?: string;
  reason?: string;
  order: { reference: string; communicationStatus: string; items: unknown[] };
  financeWhatsappE164: string | null;
  items: { reference: string; communicationStatus?: string }[];
  total: number;
  matched: boolean;
  communicationStatus: string;
  id: string;
  linkOpens: { count: number; lastOpenedAt: string | null };
  confirmations: { matched: boolean }[];
};

describe('own orders and the Finance inbox (db)', () => {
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
      [`ib_${family.slice(0, 3).toLowerCase()}_${t}`, family],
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

  const place = async (who: { id: string; cookie: string }) => {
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
          deliveryMethod: 'PICKUP',
          consent: true,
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
      [`ib-c-${t}`],
    );
    const product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `ib-p-${t}`],
    );
    variant = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'DROPSHIPPING', '{}', now()) RETURNING id`,
      [product, `IB-${t}`.toUpperCase()],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 600, 'JOD', now() - interval '1 day', $2)`,
      [variant, admin],
    );
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`IBS${t}`.toUpperCase()],
    );
    const offer = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
      [supplier, variant, `X-${t}`],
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
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(RELAXED_LIMITS)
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
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`ib_%_${t}`]);
    await app.close();
    await db.end();
  });

  it('shows Finance a new order at once, before any WhatsApp message', async () => {
    const who = await customer();
    const reference = await place(who);
    const list = (await get('/staff/finance/orders', staff.finance).expect(200))
      .body as Json;
    const row = list.items.find((i) => i.reference === reference);
    expect(row).toMatchObject({
      communicationStatus: 'ORDER_CREATED',
      paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
      productsTotalFils: 1200,
      currency: 'JOD',
      deliveryMethod: 'PICKUP',
    });
    const detail = (
      await get(`/staff/finance/orders/${reference}`, staff.finance).expect(200)
    ).body as Json;
    expect(detail.order.reference).toBe(reference);
    expect(detail.linkOpens).toEqual({ count: 0, lastOpenedAt: null });
    expect(detail.confirmations).toEqual([]);
    expect(JSON.stringify(detail)).not.toContain(who.phone.slice(1));
    expect(JSON.stringify(list)).not.toContain(who.phone.slice(1));
  });

  it('lets a customer read only their own orders', async () => {
    const mine = await customer();
    const other = await customer();
    const reference = await place(mine);
    const theirs = await place(other);
    for (const [years, number] of [
      [20, '+962790000011'],
      [19, '+962790000012'],
    ] as const) {
      await db.query(
        `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by) VALUES ($1, $2, '+962790000013', now() - $3::int * interval '1 year', $4)`,
        [randomInt(1_000_000, 2_000_000_000), number, years, admin],
      );
    }
    const own = (await get('/orders', mine.cookie).expect(200)).body as Json;
    expect(own.items.map((i) => i.reference)).toEqual([reference]);
    const view = (await get(`/orders/${reference}`, mine.cookie).expect(200))
      .body as Json;
    expect(view.order.reference).toBe(reference);
    const policy = await db.query<{ number: string }>(
      `SELECT finance_whatsapp_e164 AS number FROM app.contact_channel_policies WHERE active_from <= now() ORDER BY active_from DESC, version DESC LIMIT 1`,
    );
    expect(view.financeWhatsappE164).toBe(policy.rows[0]?.number ?? null);
    const lower = await get(
      `/orders/${reference.toLowerCase()}`,
      mine.cookie,
    ).expect(200);
    expect((lower.body as Json).order.reference).toBe(reference);
    for (const path of [
      `/orders/${theirs}`,
      '/orders/ST-0000-0000',
      '/orders/nonsense',
    ]) {
      expect(
        ((await get(path, mine.cookie).expect(404)).body as Json).error,
      ).toBe('not_found');
    }
    await post(`/orders/${theirs}/chat-link-opened`, {}, mine.cookie).expect(
      404,
    );
    await get('/orders').expect(401);
    await get(`/orders/${reference}`).expect(401);
    await get('/orders', staff.finance).expect(401);
  });

  it('records a link open as telemetry that never confirms a message', async () => {
    const who = await customer();
    const reference = await place(who);
    await post(`/orders/${reference}/chat-link-opened`, {}, who.cookie).expect(
      204,
    );
    await post(`/orders/${reference}/chat-link-opened`, {}, who.cookie).expect(
      204,
    );
    const detail = (
      await get(`/staff/finance/orders/${reference}`, staff.finance).expect(200)
    ).body as Json;
    expect(detail.linkOpens.count).toBe(2);
    expect(detail.linkOpens.lastOpenedAt).not.toBeNull();
    expect(detail.order.communicationStatus).toBe('ORDER_CREATED');
    expect(detail.confirmations).toEqual([]);
  });

  it('confirms a message only when the sender phone is the verified order phone', async () => {
    const who = await customer();
    const reference = await place(who);
    const wrong = await receipt(reference, '+962795999999').expect(201);
    expect(wrong.body).toEqual({
      matched: false,
      communicationStatus: 'CONTACT_EXCEPTION',
      holds: 'NONE',
    });
    const right = await receipt(
      reference,
      who.phone.replace('+962', '+962 '),
    ).expect(201);
    expect(right.body).toEqual({
      matched: true,
      communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED',
      holds: 'NONE',
    });
    const twice = await receipt(reference, who.phone).expect(409);
    expect((twice.body as Json).reason).toBe('already_confirmed');
    const detail = (
      await get(`/staff/finance/orders/${reference}`, staff.finance).expect(200)
    ).body as Json;
    expect(detail.confirmations.map((c) => c.matched)).toEqual([false, true]);
    expect(detail.order.communicationStatus).toBe('MESSAGE_MANUALLY_CONFIRMED');
    const audited = await db.query<{ details: { matched: boolean } }>(
      `SELECT details FROM app.audit_logs WHERE entity_id = $1 AND action = 'message_receipt' ORDER BY occurred_at`,
      [detail.id],
    );
    expect(audited.rows.map((r) => r.details.matched)).toEqual([false, true]);
  });

  it('rejects wrong references, bad phones and unknown fields', async () => {
    const who = await customer();
    const reference = await place(who);
    expect(
      ((await receipt('ST-0000-0000', who.phone).expect(404)).body as Json)
        .error,
    ).toBe('not_found');
    await receipt('not-a-reference', who.phone).expect(404);
    await receipt(reference, 'abc').expect(400);
    await receipt(reference, '').expect(400);
    await receipt(reference, 5).expect(400);
    await post(
      `/staff/finance/orders/${reference}/message-receipt`,
      { senderPhone: who.phone, matched: true },
      staff.finance,
    ).expect(400);
    await get('/staff/finance/orders/ST-0000-0000', staff.finance).expect(404);
    const detail = (
      await get(`/staff/finance/orders/${reference}`, staff.finance).expect(200)
    ).body as Json;
    expect(detail.confirmations).toEqual([]);
  });

  it('keeps the inbox and the confirmation to the right staff', async () => {
    const who = await customer();
    const reference = await place(who);
    for (const role of ['sales', 'keeper']) {
      await get('/staff/finance/orders', staff[role]).expect(403);
      await get(`/staff/finance/orders/${reference}`, staff[role]).expect(403);
      await receipt(reference, who.phone, staff[role]).expect(403);
    }
    await get('/staff/finance/orders').expect(401);
    await get('/staff/finance/orders', who.cookie).expect(401);
    await receipt(reference, who.phone, who.cookie).expect(401);
    await get('/staff/finance/orders', staff.owner).expect(200);
    await receipt(reference, who.phone, staff.owner).expect(403);
    const detail = (
      await get(`/staff/finance/orders/${reference}`, staff.finance).expect(200)
    ).body as Json;
    expect(detail.confirmations).toEqual([]);
  });

  it('refuses a confirmation on a closed order', async () => {
    const who = await customer();
    const reference = await place(who);
    await db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE reference = $1`,
      [reference],
    );
    const res = await receipt(reference, who.phone).expect(409);
    expect((res.body as Json).reason).toBe('order_closed');
  });

  it('filters and pages the inbox', async () => {
    const a = await customer();
    const b = await customer();
    const first = await place(a);
    const second = await place(b);
    await receipt(first, a.phone).expect(201);
    const confirmed = (
      await get(
        '/staff/finance/orders?communication=MESSAGE_MANUALLY_CONFIRMED&limit=100',
        staff.finance,
      ).expect(200)
    ).body as Json;
    const refs = confirmed.items.map((i) => i.reference);
    expect(refs).toContain(first);
    expect(refs).not.toContain(second);
    expect(
      confirmed.items.every(
        (i) => i.communicationStatus === 'MESSAGE_MANUALLY_CONFIRMED',
      ),
    ).toBe(true);
    const created = (
      await get(
        '/staff/finance/orders?communication=ORDER_CREATED&payment=AWAITING_WALLET_INSTRUCTIONS&limit=100',
        staff.finance,
      ).expect(200)
    ).body as Json;
    expect(created.items.map((i) => i.reference)).toContain(second);
    const noneYet = (
      await get(
        '/staff/finance/orders?payment=PAYMENT_EXCEPTION&limit=100',
        staff.finance,
      ).expect(200)
    ).body as Json;
    expect(noneYet.items.map((i) => i.reference)).not.toContain(second);
    const paged = (
      await get('/staff/finance/orders?limit=1', staff.finance).expect(200)
    ).body as Json;
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBeGreaterThanOrEqual(2);
    const next = (
      await get('/staff/finance/orders?limit=1&offset=1', staff.finance).expect(
        200,
      )
    ).body as Json;
    expect(next.items[0].reference).not.toBe(paged.items[0].reference);
    const newest = (
      await get('/staff/finance/orders?limit=100', staff.finance).expect(200)
    ).body as Json;
    expect(newest.items.map((i) => i.reference).indexOf(second)).toBeLessThan(
      newest.items.map((i) => i.reference).indexOf(first),
    );
    for (const bad of [
      'limit=0',
      'limit=101',
      'limit=x',
      'offset=-1',
      'offset=1234567',
      'limit=1000000',
      'communication=NOPE',
      'payment=NOPE',
      'sort=asc',
    ]) {
      await get(`/staff/finance/orders?${bad}`, staff.finance).expect(400);
    }
  });
});
