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
import { verifyPayment } from './payment-fixture.js';

const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';

type Item = {
  id: string;
  allocationId: string;
  quantity: number;
  unitCostFils: number;
  confirmation: {
    acceptedQuantity: number;
    confirmedUnitCostFils: number;
    priceDifferenceFils: number;
  } | null;
  failures: { reason: string; affectedQuantity: number }[];
};
type Po = {
  id: string;
  merchantReference: string;
  status: string;
  items: Item[];
};
type Json = {
  error?: string;
  reason?: string;
  id: string;
  items: {
    reference: string;
    supplierLines?: number;
    purchaseOrders?: number;
  }[];
  total: number;
  order: {
    reference: string;
    productsTotalFils: number;
    items: { variantId: string; quantity: number }[];
  };
  version: number;
  lines: {
    allocationId: string;
    quantity: number;
    supplier: { code: string };
    externalSku: string;
    latestCheck: { result: string; availableQuantity: number | null } | null;
  }[];
  purchaseOrders: Po[];
  purchaseOrder: Po;
  replayed: boolean;
  status: string;
  result: string;
  requestedQuantity: number;
};

describe('manual supplier operations (db)', () => {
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
  let product = '';
  let location = '';
  let counter = 0;
  const staff: Record<string, string> = {};
  const staffIds: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const count = async (sql: string, params: unknown[]) =>
    Number((await db.query<{ n: string }>(sql, params)).rows[0].n);

  const dropVariant = async (price = 600, sharedSupplier?: string) => {
    counter += 1;
    const sku = `PC-${t}-${counter}`.toUpperCase();
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'DROPSHIPPING', '{}', now()) RETURNING id`,
      [product, sku],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'JOD', now() - interval '1 day', $3)`,
      [id, price, admin],
    );
    const supplier =
      sharedSupplier ??
      (await one(
        `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
        [`PCS${t}${counter}`.toUpperCase()],
      ));
    const offer = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
      [supplier, id, `XP-${t}-${counter}`],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offer, `obs-${offer}`, admin],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offer, admin],
    );
    return { id, sku, supplier, offer };
  };

  const stockVariant = async (price: number, onHand: number) => {
    counter += 1;
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, 'WAREHOUSE', '{}', now()) RETURNING id`,
      [product, `PW-${t}-${counter}`.toUpperCase()],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'JOD', now() - interval '1 day', $3)`,
      [id, price, admin],
    );
    const inventory = await one(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [id, location],
    );
    await db.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
      [inventory, `pc-${t}-${counter}`, onHand, admin],
    );
    return { id, inventory };
  };

  const reserved = async (inventory: string) =>
    count('SELECT reserved AS n FROM app.inventory WHERE id = $1', [inventory]);

  const customer = async () => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
    );
    const phone = `+96279${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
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
      [`pc_${family.slice(0, 3).toLowerCase()}_${t}`, family],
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

  const pay = async (reference: string, amount: number) => {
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
  const detail = async (reference: string) =>
    (await get(`/staff/suppliers/orders/${reference}`, staff.sales).expect(200))
      .body as Json;
  const ordered = async (quantity = 2, price = 600) => {
    const v = await dropVariant(price);
    const who = await customer();
    const reference = await place(who, [{ id: v.id, quantity }]);
    const d = await detail(reference);
    return { v, who, reference, allocationId: d.lines[0].allocationId };
  };
  const paidOrder = async (quantity = 2) => {
    const o = await ordered(quantity);
    await pay(o.reference, quantity * 600);
    return o;
  };
  const makePo = async (
    reference: string,
    allocationId: string,
    quantity = 2,
    merchantReference = `PO-${randomBytes(4).toString('hex')}`,
  ) =>
    (
      await post(
        `/staff/suppliers/orders/${reference}/purchase-orders`,
        { merchantReference, items: [{ allocationId, quantity }] },
        staff.sales,
      ).expect(201)
    ).body as Json;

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
      [`pc-c-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `pc-p-${t}`],
    );
    const warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'synthetic', '+10000000', 'w@example.invalid', 'ACTIVE', now()) RETURNING id`,
      [`PC${t}`.toUpperCase()],
    );
    location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [warehouse],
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
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`pc_%_${t}`]);
    await app.close();
    await db.end();
  });

  it('shows Sales supplier orders before payment, without contact data', async () => {
    const { who, reference } = await ordered();
    const w = await stockVariant(500, 5);
    const plain = await place(await customer(), [{ id: w.id, quantity: 1 }]);
    const list = (
      await get('/staff/suppliers/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    const row = list.items.find((i) => i.reference === reference);
    expect(row).toMatchObject({ supplierLines: 1, purchaseOrders: 0 });
    expect(list.items.map((i) => i.reference)).not.toContain(plain);
    const d = await detail(reference);
    expect(d.order.reference).toBe(reference);
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ quantity: 2, latestCheck: null });
    expect(d.lines[0].supplier.code).toMatch(/^PCS/);
    expect(JSON.stringify(d)).not.toContain(who.phone.slice(1));
    await get(`/staff/suppliers/orders/${plain}`, staff.sales).expect(404);
    await get('/staff/suppliers/orders/ST-0000-0000', staff.sales).expect(404);
    await get('/staff/suppliers/orders/nonsense', staff.sales).expect(404);
  });

  it('keeps the supplier routes to Sales', async () => {
    const families = await db.query<{ family: string }>(
      `SELECT fp.family::text AS family FROM app.role_family_permissions fp
         JOIN app.permissions p ON p.id = fp.permission_id WHERE p.code = 'suppliers:operate'`,
    );
    expect(families.rows.map((r) => r.family)).toEqual(['SALES']);
    const o = await ordered();
    for (const who of ['owner', 'finance', 'keeper']) {
      await get('/staff/suppliers/orders', staff[who]).expect(403);
      await get(`/staff/suppliers/orders/${o.reference}`, staff[who]).expect(
        403,
      );
      await post(
        `/staff/suppliers/orders/${o.reference}/checks`,
        { allocationId: o.allocationId, result: 'AVAILABLE' },
        staff[who],
      ).expect(403);
      await post(
        `/staff/suppliers/orders/${o.reference}/purchase-orders`,
        {
          merchantReference: 'X',
          items: [{ allocationId: o.allocationId, quantity: 1 }],
        },
        staff[who],
      ).expect(403);
      await post(
        `/staff/suppliers/orders/${o.reference}/versions`,
        {
          consent: true,
          evidenceReference: 'e',
          items: [{ variantId: o.v.id, quantity: 1 }],
        },
        staff[who],
      ).expect(403);
    }
    await get('/staff/suppliers/orders').expect(401);
    await get('/staff/suppliers/orders', o.who.cookie).expect(401);
    for (const bad of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'offset=1234567',
      'sort=x',
    ]) {
      await get(`/staff/suppliers/orders?${bad}`, staff.sales).expect(400);
    }
    const page = (
      await get('/staff/suppliers/orders?limit=1', staff.sales).expect(200)
    ).body as Json;
    expect(page.items).toHaveLength(1);
    const next = (
      await get('/staff/suppliers/orders?limit=1&offset=1', staff.sales).expect(
        200,
      )
    ).body as Json;
    expect(next.items[0].reference).not.toBe(page.items[0].reference);
  });

  it('records non-binding availability checks before payment', async () => {
    const o = await ordered();
    const path = `/staff/suppliers/orders/${o.reference}/checks`;
    const ok = (
      await post(
        path,
        { allocationId: o.allocationId, result: 'AVAILABLE' },
        staff.sales,
      ).expect(201)
    ).body as Json;
    expect(ok).toMatchObject({ result: 'AVAILABLE', requestedQuantity: 2 });
    let d = await detail(o.reference);
    expect(d.lines[0].latestCheck).toMatchObject({
      result: 'AVAILABLE',
      availableQuantity: null,
    });
    await post(
      path,
      { allocationId: o.allocationId, result: 'PARTIAL', availableQuantity: 1 },
      staff.sales,
    ).expect(201);
    d = await detail(o.reference);
    expect(d.lines[0].latestCheck).toMatchObject({
      result: 'PARTIAL',
      availableQuantity: 1,
    });
    expect(
      await count(
        `SELECT count(*) AS n FROM app.supplier_availability_checks c JOIN app.orders o ON o.id = c.order_id WHERE o.reference = $1`,
        [o.reference],
      ),
    ).toBe(2);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs a JOIN app.orders o ON o.id = a.entity_id WHERE o.reference = $1 AND a.action = 'supplier_check'`,
        [o.reference],
      ),
    ).toBe(2);
    const refused: unknown[] = [
      { allocationId: o.allocationId, result: 'PARTIAL' },
      {
        allocationId: o.allocationId,
        result: 'AVAILABLE',
        availableQuantity: 1,
      },
      { allocationId: o.allocationId, result: 'PARTIAL', availableQuantity: 0 },
      { allocationId: o.allocationId, result: 'MAYBE' },
      { allocationId: 'x', result: 'AVAILABLE' },
      { allocationId: o.allocationId, result: 'AVAILABLE', extra: 1 },
    ];
    for (const body of refused) {
      await post(path, body, staff.sales).expect(400);
    }
    await post(
      path,
      { allocationId: o.allocationId, result: 'PARTIAL', availableQuantity: 5 },
      staff.sales,
    ).expect(400);
    const other = await ordered();
    await post(
      path,
      { allocationId: other.allocationId, result: 'AVAILABLE' },
      staff.sales,
    ).expect(404);
    await post(
      path,
      {
        allocationId: '00000000-0000-4000-8000-000000000000',
        result: 'AVAILABLE',
      },
      staff.sales,
    ).expect(404);
  });

  it('creates a purchase order only for a paid order, once per reference', async () => {
    const o = await ordered();
    const base = `/staff/suppliers/orders/${o.reference}/purchase-orders`;
    const body = {
      merchantReference: `PO-${t}-1`,
      items: [{ allocationId: o.allocationId, quantity: 2 }],
    };
    expect(
      ((await post(base, body, staff.sales).expect(409)).body as Json).reason,
    ).toBe('not_paid');
    await pay(o.reference, 1200);
    const made = (await post(base, body, staff.sales).expect(201)).body as Json;
    expect(made.replayed).toBe(false);
    expect(made.purchaseOrder).toMatchObject({
      merchantReference: `PO-${t}-1`,
      status: 'AWAITING_CONFIRMATION',
    });
    expect(made.purchaseOrder.items[0]).toMatchObject({
      quantity: 2,
      unitCostFils: 100,
      confirmation: null,
      failures: [],
    });
    const again = (await post(base, body, staff.sales).expect(200))
      .body as Json;
    expect(again.replayed).toBe(true);
    expect(again.purchaseOrder.id).toBe(made.purchaseOrder.id);
    expect(
      await count(
        'SELECT count(*) AS n FROM app.supplier_purchase_orders WHERE merchant_reference = $1',
        [`PO-${t}-1`],
      ),
    ).toBe(1);
    const changed = {
      ...body,
      items: [{ allocationId: o.allocationId, quantity: 1 }],
    };
    expect(
      ((await post(base, changed, staff.sales).expect(409)).body as Json)
        .reason,
    ).toBe('merchant_reference_conflict');
    const twice = { merchantReference: `PO-${t}-2`, items: body.items };
    expect(
      ((await post(base, twice, staff.sales).expect(409)).body as Json).reason,
    ).toBe('already_ordered');
    const d = await detail(o.reference);
    expect(d.purchaseOrders).toHaveLength(1);
    const list = (
      await get('/staff/suppliers/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    expect(
      list.items.find((i) => i.reference === o.reference)?.purchaseOrders,
    ).toBe(1);
  });

  it('refuses bad purchase orders', async () => {
    const o = await paidOrder();
    const other = await ordered();
    const base = `/staff/suppliers/orders/${o.reference}/purchase-orders`;
    const item = { allocationId: o.allocationId, quantity: 2 };
    expect(
      (
        (
          await post(
            base,
            { merchantReference: 'A', items: [{ ...item, quantity: 3 }] },
            staff.sales,
          ).expect(409)
        ).body as Json
      ).reason,
    ).toBe('exceeds_allocation');
    await post(
      base,
      {
        merchantReference: 'A',
        items: [{ allocationId: other.allocationId, quantity: 1 }],
      },
      staff.sales,
    ).expect(404);
    await post(
      base,
      {
        merchantReference: 'A',
        items: [
          { allocationId: '00000000-0000-4000-8000-000000000000', quantity: 1 },
        ],
      },
      staff.sales,
    ).expect(404);
    const bad: unknown[] = [
      { merchantReference: '', items: [item] },
      { merchantReference: ' A', items: [item] },
      { merchantReference: 'x'.repeat(65), items: [item] },
      { merchantReference: 'A', items: [] },
      { merchantReference: 'A', items: [item, item] },
      { merchantReference: 'A', items: [{ ...item, quantity: 0 }] },
      { merchantReference: 'A', items: [{ ...item, extra: 1 }] },
      { merchantReference: 'A' },
    ];
    for (const body of bad) {
      await post(base, body, staff.sales).expect(400);
    }
    expect(
      await count(
        'SELECT count(*) AS n FROM app.supplier_purchase_orders p JOIN app.orders o ON o.id = p.order_id WHERE o.reference = $1',
        [o.reference],
      ),
    ).toBe(0);
  });

  it('derives the purchase order status from confirmations and reports price changes', async () => {
    const full = await paidOrder();
    const po = (await makePo(full.reference, full.allocationId)).purchaseOrder;
    const url = `/staff/suppliers/purchase-orders/${po.id}/confirmations`;
    const confirmation = {
      itemId: po.items[0].id,
      acceptedQuantity: 2,
      confirmedUnitCostFils: 120,
      evidenceReference: 'whatsapp:supplier-msg-1',
    };
    const done = (await post(url, confirmation, staff.sales).expect(201))
      .body as Po;
    expect(done.status).toBe('CONFIRMED');
    expect(done.items[0].confirmation).toMatchObject({
      acceptedQuantity: 2,
      confirmedUnitCostFils: 120,
      priceDifferenceFils: 20,
    });
    expect(
      ((await post(url, confirmation, staff.sales).expect(409)).body as Json)
        .reason,
    ).toBe('already_confirmed');

    const part = await paidOrder();
    const p2 = (await makePo(part.reference, part.allocationId)).purchaseOrder;
    const partial = (
      await post(
        `/staff/suppliers/purchase-orders/${p2.id}/confirmations`,
        {
          ...confirmation,
          itemId: p2.items[0].id,
          acceptedQuantity: 1,
          confirmedUnitCostFils: 100,
        },
        staff.sales,
      ).expect(201)
    ).body as Po;
    expect(partial.status).toBe('PARTIAL');

    const none = await paidOrder();
    const p3 = (await makePo(none.reference, none.allocationId)).purchaseOrder;
    const rejected = (
      await post(
        `/staff/suppliers/purchase-orders/${p3.id}/confirmations`,
        { ...confirmation, itemId: p3.items[0].id, acceptedQuantity: 0 },
        staff.sales,
      ).expect(201)
    ).body as Po;
    expect(rejected.status).toBe('REJECTED');

    const over = await paidOrder();
    const p4 = (await makePo(over.reference, over.allocationId)).purchaseOrder;
    const u4 = `/staff/suppliers/purchase-orders/${p4.id}/confirmations`;
    expect(
      (
        (
          await post(
            u4,
            { ...confirmation, itemId: p4.items[0].id, acceptedQuantity: 3 },
            staff.sales,
          ).expect(409)
        ).body as Json
      ).reason,
    ).toBe('exceeds_requested');
    await post(
      u4,
      { ...confirmation, itemId: po.items[0].id },
      staff.sales,
    ).expect(404);
    const badBodies: unknown[] = [
      { ...confirmation, itemId: p4.items[0].id, acceptedQuantity: -1 },
      { ...confirmation, itemId: p4.items[0].id, confirmedUnitCostFils: 0 },
      { ...confirmation, itemId: p4.items[0].id, evidenceReference: '' },
      {
        ...confirmation,
        itemId: p4.items[0].id,
        evidenceReference: 'x'.repeat(501),
      },
      { ...confirmation, itemId: 'nope' },
      { ...confirmation, itemId: p4.items[0].id, extra: 1 },
    ];
    for (const body of badBodies) {
      await post(u4, body, staff.sales).expect(400);
    }
    await post(
      '/staff/suppliers/purchase-orders/nope/confirmations',
      confirmation,
      staff.sales,
    ).expect(404);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE action = 'supplier_confirm' AND entity_id = (SELECT id FROM app.orders WHERE reference = $1)`,
        [full.reference],
      ),
    ).toBe(1);
  });

  it('records supplier failures with evidence and keeps the purchase order open', async () => {
    const o = await paidOrder();
    const po = (await makePo(o.reference, o.allocationId)).purchaseOrder;
    const url = `/staff/suppliers/purchase-orders/${po.id}/failures`;
    const failure = {
      itemId: po.items[0].id,
      reason: 'PRICE_CHANGED',
      affectedQuantity: 2,
      evidenceReference: 'email:supplier-2',
    };
    const res = (await post(url, failure, staff.sales).expect(201)).body as Po;
    expect(res.status).toBe('AWAITING_CONFIRMATION');
    expect(res.items[0].failures).toEqual([
      expect.objectContaining({ reason: 'PRICE_CHANGED', affectedQuantity: 2 }),
    ]);
    expect(
      (
        (
          await post(
            url,
            { ...failure, affectedQuantity: 3 },
            staff.sales,
          ).expect(409)
        ).body as Json
      ).reason,
    ).toBe('exceeds_requested');
    for (const body of [
      { ...failure, reason: 'LOST' },
      { ...failure, affectedQuantity: 0 },
      { ...failure, evidenceReference: '' },
      { ...failure, extra: 1 },
    ]) {
      await post(url, body, staff.sales).expect(400);
    }
    await post(
      url,
      { ...failure, itemId: '00000000-0000-4000-8000-000000000000' },
      staff.sales,
    ).expect(404);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE action = 'supplier_failure' AND entity_id = (SELECT id FROM app.orders WHERE reference = $1)`,
        [o.reference],
      ),
    ).toBe(1);
  });

  it('keeps an unknown outcome unknown and still accepts a late confirmation', async () => {
    const o = await paidOrder();
    const po = (await makePo(o.reference, o.allocationId)).purchaseOrder;
    const url = `/staff/suppliers/purchase-orders/${po.id}/status`;
    expect(
      (
        (await post(url, { status: 'UNKNOWN' }, staff.sales).expect(201))
          .body as Po
      ).status,
    ).toBe('UNKNOWN');
    expect(
      (
        (await post(url, { status: 'UNKNOWN' }, staff.sales).expect(409))
          .body as Json
      ).reason,
    ).toBe('invalid_transition');
    expect(
      (
        (await post(url, { status: 'ESCALATED' }, staff.sales).expect(201))
          .body as Po
      ).status,
    ).toBe('ESCALATED');
    expect(
      (
        (await post(url, { status: 'UNKNOWN' }, staff.sales).expect(409))
          .body as Json
      ).reason,
    ).toBe('invalid_transition');
    for (const body of [
      { status: 'CONFIRMED' },
      { status: 'REJECTED' },
      {},
      { status: 'ESCALATED', x: 1 },
    ]) {
      await post(url, body, staff.sales).expect(400);
    }
    await post(
      '/staff/suppliers/purchase-orders/00000000-0000-4000-8000-000000000000/status',
      { status: 'UNKNOWN' },
      staff.sales,
    ).expect(404);
    await post(url, { status: 'UNKNOWN' }, staff.owner).expect(403);
    const late = (
      await post(
        `/staff/suppliers/purchase-orders/${po.id}/confirmations`,
        {
          itemId: po.items[0].id,
          acceptedQuantity: 2,
          confirmedUnitCostFils: 100,
          evidenceReference: 'late-call',
        },
        staff.sales,
      ).expect(201)
    ).body as Po;
    expect(late.status).toBe('CONFIRMED');
    const direct = await paidOrder();
    const p2 = (await makePo(direct.reference, direct.allocationId))
      .purchaseOrder;
    expect(
      (
        (
          await post(
            `/staff/suppliers/purchase-orders/${p2.id}/status`,
            { status: 'ESCALATED' },
            staff.sales,
          ).expect(201)
        ).body as Po
      ).status,
    ).toBe('ESCALATED');
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE action IN ('supplier_po_unknown', 'supplier_po_escalated') AND entity_id = (SELECT id FROM app.orders WHERE reference = $1)`,
        [o.reference],
      ),
    ).toBe(2);
  });

  it('replaces the items of an unpaid order with a new version under the same reference', async () => {
    const dropA = await dropVariant(600);
    const dropB = await dropVariant(700);
    const stock = await stockVariant(500, 5);
    const who = await customer();
    const reference = await place(who, [
      { id: dropA.id, quantity: 2 },
      { id: stock.id, quantity: 1 },
    ]);
    expect(await reserved(stock.inventory)).toBe(1);
    const url = `/staff/suppliers/orders/${reference}/versions`;
    const res = (
      await post(
        url,
        {
          consent: true,
          evidenceReference: 'whatsapp:customer-ok',
          items: [{ variantId: dropB.id, quantity: 3 }],
        },
        staff.sales,
      ).expect(201)
    ).body as Json;
    expect(res.version).toBe(2);
    expect(res.order.reference).toBe(reference);
    expect(res.order.productsTotalFils).toBe(2100);
    expect(res.order.items.map((i) => i.variantId)).toEqual([dropB.id]);
    expect(await reserved(stock.inventory)).toBe(0);
    expect(
      await count(
        'SELECT count(*) AS n FROM app.order_versions v JOIN app.orders o ON o.id = v.order_id WHERE o.reference = $1',
        [reference],
      ),
    ).toBe(2);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1 AND a.state = 'SUPERSEDED'`,
        [reference],
      ),
    ).toBe(2);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1 AND a.state = 'ACTIVE'`,
        [reference],
      ),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.order_versions v JOIN app.orders o ON o.id = v.order_id WHERE o.reference = $1 AND v.version_number = 2 AND v.consented_at IS NOT NULL`,
        [reference],
      ),
    ).toBe(1);
    const mine = (await get(`/orders/${reference}`, who.cookie).expect(200))
      .body as { order: Json['order'] };
    expect(mine.order.productsTotalFils).toBe(2100);
    const d = await detail(reference);
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ quantity: 3 });
    expect(
      await count(
        `SELECT count(*) AS n FROM app.audit_logs a JOIN app.orders o ON o.id = a.entity_id WHERE o.reference = $1 AND a.action = 'order_version'`,
        [reference],
      ),
    ).toBe(1);
    const finance = (
      await get('/staff/finance/orders?limit=100', staff.finance).expect(200)
    ).body as Json;
    expect(finance.items.filter((i) => i.reference === reference)).toHaveLength(
      1,
    );
  });

  it('refuses a replacement that is not allowed and changes nothing', async () => {
    const dropA = await dropVariant(600);
    const stock = await stockVariant(500, 2);
    const who = await customer();
    const reference = await place(who, [
      { id: dropA.id, quantity: 1 },
      { id: stock.id, quantity: 1 },
    ]);
    const url = `/staff/suppliers/orders/${reference}/versions`;
    const ok = {
      consent: true,
      evidenceReference: 'e',
      items: [{ variantId: dropA.id, quantity: 1 }],
    };
    for (const body of [
      { ...ok, consent: false },
      { evidenceReference: 'e', items: ok.items },
      { ...ok, evidenceReference: '' },
      { ...ok, items: [] },
      { ...ok, items: [ok.items[0], ok.items[0]] },
      { ...ok, items: [{ variantId: dropA.id, quantity: 11 }] },
      { ...ok, items: [{ variantId: 'x', quantity: 1 }] },
      { ...ok, extra: 1 },
    ]) {
      await post(url, body, staff.sales).expect(400);
    }
    const gone = await dropVariant(600);
    await db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now() WHERE id = $1`,
      [gone.id],
    );
    expect(
      (
        (
          await post(
            url,
            { ...ok, items: [{ variantId: gone.id, quantity: 1 }] },
            staff.sales,
          ).expect(409)
        ).body as Json
      ).reason,
    ).toBe('unavailable');
    const scarce = await stockVariant(500, 1);
    const rival = await customer();
    await place(rival, [{ id: scarce.id, quantity: 1 }]);
    expect(
      (
        (
          await post(
            url,
            { ...ok, items: [{ variantId: scarce.id, quantity: 1 }] },
            staff.sales,
          ).expect(409)
        ).body as Json
      ).reason,
    ).toBe('insufficient_stock');
    expect(
      await count(
        'SELECT count(*) AS n FROM app.order_versions v JOIN app.orders o ON o.id = v.order_id WHERE o.reference = $1',
        [reference],
      ),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1 AND a.state = 'ACTIVE'`,
        [reference],
      ),
    ).toBe(2);
    expect(await reserved(stock.inventory)).toBe(1);
    const plain = await place(await customer(), [
      { id: (await stockVariant(500, 3)).id, quantity: 1 },
    ]);
    await post(
      `/staff/suppliers/orders/${plain}/versions`,
      ok,
      staff.sales,
    ).expect(404);
    await pay(reference, 1100);
    expect(
      ((await post(url, ok, staff.sales).expect(409)).body as Json).reason,
    ).toBe('payment_started');
  });

  it('lists only open supplier orders, newest first', async () => {
    const first = await ordered();
    const second = await ordered();
    const closed = await ordered();
    await db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE reference = $1`,
      [closed.reference],
    );
    const list = (
      await get('/staff/suppliers/orders?limit=100', staff.sales).expect(200)
    ).body as Json;
    const refs = list.items.map((i) => i.reference);
    expect(refs).not.toContain(closed.reference);
    expect(refs.indexOf(second.reference)).toBeLessThan(
      refs.indexOf(first.reference),
    );
  });

  it('works only on supplier allocations of the order, one supplier at a time', async () => {
    const drop = await dropVariant();
    const stock = await stockVariant(500, 5);
    const who = await customer();
    const reference = await place(who, [
      { id: drop.id, quantity: 1 },
      { id: stock.id, quantity: 1 },
    ]);
    const warehouseAllocation = await one(
      `SELECT a.id FROM app.fulfillment_allocations a JOIN app.orders o ON o.id = a.order_id WHERE o.reference = $1 AND a.source_type = 'WAREHOUSE'`,
      [reference],
    );
    await post(
      `/staff/suppliers/orders/${reference}/checks`,
      { allocationId: warehouseAllocation, result: 'AVAILABLE' },
      staff.sales,
    ).expect(404);
    await pay(reference, 1100);
    await post(
      `/staff/suppliers/orders/${reference}/purchase-orders`,
      {
        merchantReference: 'W1',
        items: [{ allocationId: warehouseAllocation, quantity: 1 }],
      },
      staff.sales,
    ).expect(404);
    const d = await detail(reference);
    expect(d.lines).toHaveLength(1);

    const a = await dropVariant();
    const b = await dropVariant();
    const two = await place(await customer(), [
      { id: a.id, quantity: 1 },
      { id: b.id, quantity: 1 },
    ]);
    await pay(two, 1200);
    const lines = (await detail(two)).lines;
    const mixed = await post(
      `/staff/suppliers/orders/${two}/purchase-orders`,
      {
        merchantReference: 'M1',
        items: lines.map((l) => ({
          allocationId: l.allocationId,
          quantity: 1,
        })),
      },
      staff.sales,
    ).expect(409);
    expect((mixed.body as Json).reason).toBe('mixed_suppliers');
  });

  it('replays only the same set of purchase order lines', async () => {
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`PCSH${t}`.toUpperCase()],
    );
    const a = await dropVariant(600, supplier);
    const b = await dropVariant(600, supplier);
    const reference = await place(await customer(), [
      { id: a.id, quantity: 1 },
      { id: b.id, quantity: 1 },
    ]);
    await pay(reference, 1200);
    const lines = (await detail(reference)).lines;
    expect(lines).toHaveLength(2);
    const path = `/staff/suppliers/orders/${reference}/purchase-orders`;
    const both = {
      merchantReference: `SH-${t}`,
      items: lines.map((l) => ({ allocationId: l.allocationId, quantity: 1 })),
    };
    const made = (await post(path, both, staff.sales).expect(201)).body as Json;
    expect(made.purchaseOrder.items).toHaveLength(2);
    expect(
      ((await post(path, both, staff.sales).expect(200)).body as Json)
        .purchaseOrder.id,
    ).toBe(made.purchaseOrder.id);
    const subset = { ...both, items: [both.items[0]] };
    expect(
      ((await post(path, subset, staff.sales).expect(409)).body as Json).reason,
    ).toBe('merchant_reference_conflict');
  });

  it('refuses a purchase order when the offer has no cost left', async () => {
    const o = await paidOrder();
    await db.query(`DELETE FROM app.supplier_offer_costs WHERE offer_id = $1`, [
      o.v.offer,
    ]);
    const res = await post(
      `/staff/suppliers/orders/${o.reference}/purchase-orders`,
      {
        merchantReference: `NC-${t}`,
        items: [{ allocationId: o.allocationId, quantity: 2 }],
      },
      staff.sales,
    ).expect(409);
    expect((res.body as Json).reason).toBe('no_cost');
  });

  it('leaves the decision of who may operate suppliers to the database as well', async () => {
    const o = await paidOrder();
    const id = await one(
      `SELECT id FROM app.permissions WHERE code = 'suppliers:operate'`,
    );
    await db.query(
      `INSERT INTO app.role_family_permissions (family, permission_id) VALUES ('STORE_OWNER', $1)`,
      [id],
    );
    try {
      await get('/staff/suppliers/orders', staff.owner).expect(200);
      await post(
        `/staff/suppliers/orders/${o.reference}/purchase-orders`,
        {
          merchantReference: `OW-${t}`,
          items: [{ allocationId: o.allocationId, quantity: 1 }],
        },
        staff.owner,
      ).expect(403);
      await post(
        `/staff/suppliers/orders/${o.reference}/checks`,
        { allocationId: o.allocationId, result: 'AVAILABLE' },
        staff.owner,
      ).expect(403);
      await post(
        `/staff/suppliers/orders/${o.reference}/versions`,
        {
          consent: true,
          evidenceReference: 'e',
          items: [{ variantId: o.v.id, quantity: 1 }],
        },
        staff.owner,
      ).expect(403);
    } finally {
      await db.query(
        `DELETE FROM app.role_family_permissions WHERE family = 'STORE_OWNER' AND permission_id = $1`,
        [id],
      );
    }
    expect(
      await count(
        'SELECT count(*) AS n FROM app.supplier_purchase_orders p JOIN app.orders o ON o.id = p.order_id WHERE o.reference = $1',
        [o.reference],
      ),
    ).toBe(0);
  });

  it('refuses evidence with surrounding spaces', async () => {
    const o = await paidOrder();
    const po = (await makePo(o.reference, o.allocationId)).purchaseOrder;
    const body = {
      itemId: po.items[0].id,
      acceptedQuantity: 2,
      confirmedUnitCostFils: 100,
    };
    await post(
      `/staff/suppliers/purchase-orders/${po.id}/confirmations`,
      { ...body, evidenceReference: ' call' },
      staff.sales,
    ).expect(400);
    await post(
      `/staff/suppliers/purchase-orders/${po.id}/confirmations`,
      { ...body, evidenceReference: 'call ' },
      staff.sales,
    ).expect(400);
  });

  it('creates one purchase order when the same request runs at once', async () => {
    const o = await paidOrder();
    const base = `/staff/suppliers/orders/${o.reference}/purchase-orders`;
    const body = {
      merchantReference: `PO-${t}-race`,
      items: [{ allocationId: o.allocationId, quantity: 2 }],
    };
    const res = await Promise.all(
      Array.from({ length: 6 }, () => post(base, body, staff.sales)),
    );
    const codes = res.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 200)).toHaveLength(5);
    expect(
      await count(
        'SELECT count(*) AS n FROM app.supplier_purchase_orders WHERE merchant_reference = $1',
        [`PO-${t}-race`],
      ),
    ).toBe(1);
  });

  it('lets only one of two competing references order the same lines', async () => {
    const o = await paidOrder();
    const base = `/staff/suppliers/orders/${o.reference}/purchase-orders`;
    const items = [{ allocationId: o.allocationId, quantity: 2 }];
    const res = await Promise.all(
      ['a', 'b', 'c', 'd'].map((x) =>
        post(base, { merchantReference: `PO-${t}-${x}`, items }, staff.sales),
      ),
    );
    const codes = res.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(3);
    expect(
      await count(
        `SELECT count(*) AS n FROM app.supplier_purchase_orders po JOIN app.orders o ON o.id = po.order_id WHERE o.reference = $1`,
        [o.reference],
      ),
    ).toBe(1);
  });

  it('records one confirmation when the same confirmation runs at once', async () => {
    const o = await paidOrder();
    const po = (await makePo(o.reference, o.allocationId)).purchaseOrder;
    const url = `/staff/suppliers/purchase-orders/${po.id}/confirmations`;
    const body = {
      itemId: po.items[0].id,
      acceptedQuantity: 2,
      confirmedUnitCostFils: 100,
      evidenceReference: 'whatsapp:race-1',
    };
    const res = await Promise.all(
      Array.from({ length: 5 }, () => post(url, body, staff.sales)),
    );
    const codes = res.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(4);
    expect(
      await count(
        'SELECT count(*) AS n FROM app.supplier_confirmations WHERE purchase_order_item_id = $1',
        [po.items[0].id],
      ),
    ).toBe(1);
  });
});
