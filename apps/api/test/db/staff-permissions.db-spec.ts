import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService } from '../../src/auth/session.service.js';
import { AuthzService } from '../../src/authz/authz.service.js';
import { PERMISSIONS } from '../../src/authz/permissions.js';
import { configureApp } from '../../src/configure-app.js';
import { FieldCipher } from '../../src/crypto/field-cipher.js';
import { StaffOrdersService } from '../../src/staff/staff-orders.service.js';
import { verifyPayment, type Payment } from './payment-fixture.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const STAFF = '__Host-store_staff';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHECK = '23514';

const MATRIX: Record<string, string[]> = {
  STORE_OWNER: [
    'audit:read_all',
    'catalog:edit',
    'config:edit',
    'costs:edit',
    'costs:read',
    'customers:read_location_paid',
    'customers:read_location_unpaid',
    'customers:read_phone_paid',
    'customers:read_phone_unpaid',
    'fulfilment:update',
    'orders:read_paid',
    'orders:read_unpaid',
    'prices:edit',
    'refunds:approve_large',
    'staff:manage',
    'stock:move',
  ],
  FINANCE: [
    'audit:read_finance',
    'costs:read',
    'customers:read_location_unpaid',
    'customers:read_phone_paid',
    'customers:read_phone_unpaid',
    'orders:read_paid',
    'orders:read_unpaid',
    'payments:verify',
    'refunds:approve',
    'refunds:execute',
    'refunds:request',
  ],
  SALES: [
    'customers:read_location_paid',
    'customers:read_phone_paid',
    'fulfilment:update',
    'orders:read_paid',
    'refunds:request',
    'suppliers:operate',
  ],
  WAREHOUSE_OPERATIONS: ['orders:read_fulfilment', 'stock:move'],
};

const reference = () => {
  const part = () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      '',
    );
  return `ST-${part()}-${part()}`;
};

type World = {
  admin: string;
  owner: string;
  finance: string;
  sales: string;
  keeper: string;
  nobody: string;
  roles: Record<string, string>;
  customer: string;
  unpaid: string;
  paid: string;
  elsewhere: string;
  catalog: {
    category: string;
    product: string;
    variant: string;
    price: string;
    policy: string;
  };
  places: { warehouse: string; location: string; inventory: string }[];
  payments: Payment[];
};

describe('staff permission matrix and IDOR (db)', () => {
  let app: INestApplication<App>;
  let migrator: pg.Client;
  let other: pg.Client;
  let sessions: SessionService;
  let authz: AuthzService;
  let ordersService: StaffOrdersService;
  let cipher: FieldCipher;
  let w: World;
  const cookies: Record<string, string> = {};
  const previousOrigins = process.env.ALLOWED_ORIGINS;

  const one = async (sql: string, params: unknown[] = []) =>
    (await migrator.query<{ id: string }>(sql, params)).rows[0].id;
  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path);
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req;
  };
  const staffUser = () =>
    one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
  const grant = (user: string, role: string, by: string) =>
    migrator.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [user, role, by],
    );
  const signIn = async (user: string) => {
    await migrator.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [user, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: user,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return `${STAFF}=${issued.token}`;
  };
  const seal = (purpose: Parameters<FieldCipher['seal']>[0], text: string) =>
    cipher.seal(purpose, text);

  const place = async () => {
    const t = randomBytes(4).toString('hex').toUpperCase();
    const warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`W-${t}`],
    );
    const location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [warehouse],
    );
    const inventory = await one(
      `INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id`,
      [w.catalog.variant, location],
    );
    await migrator.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', 10, 0, $3)`,
      [inventory, randomUUID(), w.admin],
    );
    return { warehouse, location, inventory };
  };
  const order = async (
    at: { warehouse: string; inventory: string },
    phoneId: string,
  ) => {
    const address = seal(
      'order_versions.address_ciphertext',
      'Block 3, Street 7, House 12',
    );
    await migrator.query('BEGIN');
    const id = await one(
      `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
      [
        reference(),
        w.customer,
        phoneId,
        randomBytes(32),
        randomUUID(),
        w.catalog.policy,
      ],
    );
    const version = await one(
      `INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, destination_country, products_total_fils) VALUES ($1, 1, 'DELIVERY', $2, $3, 'fee-v1', 'DE', 3000) RETURNING id`,
      [id, address.ciphertext, address.keyVersion],
    );
    const item = await one(
      `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, 'SKU-PERM', 'ar', 'en', 2, 1500, 3000) RETURNING id`,
      [version, w.catalog.variant, w.catalog.price],
    );
    const group = await one(
      `INSERT INTO app.order_fulfillment_groups (order_id, source_type, warehouse_id, updated_at) VALUES ($1, 'WAREHOUSE', $2, now()) RETURNING id`,
      [id, at.warehouse],
    );
    await migrator.query(
      `INSERT INTO app.fulfillment_allocations (group_id, order_id, order_item_id, variant_id, source_type, inventory_id, quantity, updated_at) VALUES ($1, $2, $3, $4, 'WAREHOUSE', $5, 2, now())`,
      [group, id, item, w.catalog.variant, at.inventory],
    );
    const spot = seal(
      'order_delivery_locations.location_ciphertext',
      '29.3759,47.9774',
    );
    await migrator.query(
      `INSERT INTO app.order_delivery_locations (order_id, location_ciphertext, key_version, recorded_by) VALUES ($1, $2, $3, $4)`,
      [id, spot.ciphertext, spot.keyVersion, w.admin],
    );
    await migrator.query('COMMIT');
    return id;
  };

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    const connect = (user: string, secret: string) =>
      new pg.Client({
        host: 'postgres',
        port: 5432,
        database: 'store_dev',
        user,
        password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
      });
    migrator = connect('store_migrator', 'pg_migrator_password');
    other = connect('store_migrator', 'pg_migrator_password');
    await migrator.connect();
    await other.connect();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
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
    authz = moduleRef.get(AuthzService);
    ordersService = moduleRef.get(StaffOrdersService);
    cipher = moduleRef.get(FieldCipher);

    w = { roles: {}, places: [], payments: [] } as unknown as World;
    w.admin = await staffUser();
    for (const key of [
      'owner',
      'finance',
      'sales',
      'keeper',
      'nobody',
    ] as const) {
      w[key] = await staffUser();
    }
    const t = randomBytes(4).toString('hex');
    for (const family of [
      'STORE_OWNER',
      'FINANCE',
      'SALES',
      'WAREHOUSE_OPERATIONS',
    ]) {
      w.roles[family] = await one(
        `INSERT INTO app.roles (code, family) VALUES ($1, $2) RETURNING id`,
        [`${family.slice(0, 3).toLowerCase()}_${t}`, family],
      );
    }
    await grant(w.owner, w.roles.STORE_OWNER, w.admin);
    await grant(w.finance, w.roles.FINANCE, w.admin);
    await grant(w.sales, w.roles.SALES, w.admin);
    await grant(w.keeper, w.roles.WAREHOUSE_OPERATIONS, w.admin);
    const tc = t.toUpperCase();
    const category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`c-${t}`],
    );
    const product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `p-${t}`],
    );
    const variant = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
      [product, `SKU-${tc}`],
    );
    const price = await one(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
      [variant, w.admin],
    );
    const policy = await one(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, 5, now() - interval '1 minute', $2) RETURNING id`,
      [randomInt(1, 2_000_000_000), w.admin],
    );
    w.catalog = { category, product, variant, price, policy };
    w.places = [await place(), await place()];
    await migrator.query(
      'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
      [w.keeper, w.places[0].location, w.admin],
    );
    w.customer = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
    );
    const phone = seal('user_phones.phone_ciphertext', '+962791234567');
    const phoneId = await one(
      `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, $3, $4, 1, now()) RETURNING id`,
      [w.customer, phone.ciphertext, phone.keyVersion, randomBytes(32)],
    );
    w.unpaid = await order(w.places[0], phoneId);
    w.paid = await order(w.places[0], phoneId);
    w.elsewhere = await order(w.places[1], phoneId);
    for (const id of [w.paid, w.elsewhere]) {
      await migrator.query('BEGIN');
      w.payments.push(await verifyPayment(migrator, id, 3000));
      await migrator.query('COMMIT');
    }
    for (const key of [
      'owner',
      'finance',
      'sales',
      'keeper',
      'nobody',
    ] as const) {
      cookies[key] = await signIn(w[key]);
    }
  });

  afterAll(async () => {
    await migrator.query('ROLLBACK').catch(() => undefined);
    const staff = [w.owner, w.finance, w.sales, w.keeper, w.nobody].filter(
      Boolean,
    );
    const orders = (
      await migrator.query<{ id: string }>(
        'SELECT id FROM app.orders WHERE user_id = $1',
        [w.customer ?? null],
      )
    ).rows.map((r) => r.id);
    await migrator.query(
      'DELETE FROM app.audit_logs WHERE entity_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [staff],
    );
    await migrator.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
      [staff],
    );
    await migrator.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [staff],
    );
    await migrator.query(
      'DELETE FROM app.user_location_grants WHERE user_id = ANY($1)',
      [staff],
    );
    for (const table of [
      'sales_handoffs',
      'order_status_events',
      'outbox_events',
    ]) {
      await migrator.query(
        `DELETE FROM app.${table} WHERE ${table === 'outbox_events' ? 'aggregate_id' : 'order_id'} = ANY($1)`,
        [orders],
      );
    }
    await migrator.query(
      'DELETE FROM app.payment_mismatches WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.financial_postings WHERE order_id = ANY($1) AND reversal_of IS NOT NULL',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.financial_postings WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.wallet_credit_verifications WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.order_delivery_locations WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.fulfillment_allocations WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.order_fulfillment_groups WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.order_items WHERE version_id IN (SELECT id FROM app.order_versions WHERE order_id = ANY($1))',
      [orders],
    );
    await migrator.query(
      'DELETE FROM app.order_versions WHERE order_id = ANY($1)',
      [orders],
    );
    await migrator.query('DELETE FROM app.orders WHERE id = ANY($1)', [orders]);
    const inventories = w.places.map((p) => p.inventory).filter(Boolean);
    await migrator.query(
      'DELETE FROM app.stock_movements WHERE inventory_id = ANY($1)',
      [inventories],
    );
    await migrator.query('DELETE FROM app.inventory WHERE id = ANY($1)', [
      inventories,
    ]);
    await migrator.query(
      'DELETE FROM app.inventory_locations WHERE id = ANY($1)',
      [w.places.map((p) => p.location)],
    );
    await migrator.query('DELETE FROM app.warehouses WHERE id = ANY($1)', [
      w.places.map((p) => p.warehouse),
    ]);
    await migrator.query('DELETE FROM app.user_phones WHERE user_id = $1', [
      w.customer,
    ]);
    await migrator.query('DELETE FROM app.order_policies WHERE id = $1', [
      w.catalog.policy,
    ]);
    await migrator.query('DELETE FROM app.variant_prices WHERE id = $1', [
      w.catalog.price,
    ]);
    await migrator.query('DELETE FROM app.product_variants WHERE id = $1', [
      w.catalog.variant,
    ]);
    await migrator.query('DELETE FROM app.products WHERE id = $1', [
      w.catalog.product,
    ]);
    await migrator.query('DELETE FROM app.categories WHERE id = $1', [
      w.catalog.category,
    ]);
    const { removePayments } = await import('./payment-fixture.js');
    await removePayments(migrator, w.payments);
    await migrator.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
      Object.values(w.roles),
    ]);
    await migrator.query('DELETE FROM app.roles WHERE id = ANY($1)', [
      Object.values(w.roles),
    ]);
    await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [
      [...staff, w.admin, w.customer],
    ]);
    await other.end();
    await migrator.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('seeds exactly the approved matrix and nothing for inactive families', async () => {
    const { rows } = await migrator.query<{ family: string; codes: string[] }>(
      `SELECT fp.family::text AS family, array_agg(p.code ORDER BY p.code) AS codes
         FROM app.role_family_permissions fp JOIN app.permissions p ON p.id = fp.permission_id
        GROUP BY fp.family ORDER BY fp.family`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.family, r.codes]))).toEqual(
      MATRIX,
    );
    const codes = await migrator.query<{ code: string }>(
      `SELECT code FROM app.permissions WHERE code = ANY($1) ORDER BY code`,
      [[...PERMISSIONS]],
    );
    expect(codes.rows.map((r) => r.code)).toEqual(
      [...PERMISSIONS].sort((a, b) => (a < b ? -1 : 1)),
    );
  });

  it('keeps the matrix read-only for the application role', async () => {
    const appClient = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_app',
      password: readFileSync('/run/secrets/pg_app_password', 'utf8').trim(),
    });
    await appClient.connect();
    await appClient.query('BEGIN');
    try {
      for (const sql of [
        `INSERT INTO app.permissions (code) VALUES ('x:y')`,
        `INSERT INTO app.role_family_permissions (family, permission_id) SELECT 'SALES', id FROM app.permissions WHERE code = 'refunds:execute'`,
        `DELETE FROM app.role_family_permissions`,
        `UPDATE app.role_family_permissions SET family = 'SALES'`,
      ]) {
        await appClient.query('SAVEPOINT attempt');
        await expect(appClient.query(sql)).rejects.toMatchObject({
          code: '42501',
        });
        await appClient.query('ROLLBACK TO SAVEPOINT attempt');
      }
    } finally {
      await appClient.query('ROLLBACK');
      await appClient.end();
    }
  });

  it('never lets one user hold Finance and Sales, also under concurrent grants', async () => {
    const both = await staffUser();
    try {
      await grant(both, w.roles.FINANCE, w.admin);
      await expect(grant(both, w.roles.SALES, w.admin)).rejects.toMatchObject({
        code: CHECK,
      });
      await migrator.query(
        `UPDATE app.user_roles SET revoked_at = now(), revoked_by = $2 WHERE user_id = $1`,
        [both, w.admin],
      );
      await grant(both, w.roles.SALES, w.admin);
      await expect(grant(both, w.roles.FINANCE, w.admin)).rejects.toMatchObject(
        { code: CHECK },
      );

      const race = await staffUser();
      await migrator.query('BEGIN');
      await other.query('BEGIN');
      try {
        await grant(race, w.roles.FINANCE, w.admin);
        const second = other.query(
          'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
          [race, w.roles.SALES, w.admin],
        );
        await new Promise((resolve) => setTimeout(resolve, 200));
        await migrator.query('COMMIT');
        await expect(second).rejects.toMatchObject({ code: CHECK });
      } finally {
        await other.query('ROLLBACK');
        await migrator.query('ROLLBACK').catch(() => undefined);
        await migrator.query('DELETE FROM app.user_roles WHERE user_id = $1', [
          race,
        ]);
        await migrator.query('DELETE FROM app.users WHERE id = $1', [race]);
      }
    } finally {
      await migrator.query('DELETE FROM app.user_roles WHERE user_id = $1', [
        both,
      ]);
      await migrator.query('DELETE FROM app.users WHERE id = $1', [both]);
    }
  });

  it("lists each role's permissions", async () => {
    for (const [key, family] of [
      ['owner', 'STORE_OWNER'],
      ['finance', 'FINANCE'],
      ['sales', 'SALES'],
      ['keeper', 'WAREHOUSE_OPERATIONS'],
    ] as const) {
      const res = await get('/staff/me/permissions', cookies[key]).expect(200);
      expect(
        [...(res.body.permissions as string[])].sort((a, b) =>
          a < b ? -1 : 1,
        ),
      ).toEqual(MATRIX[family]);
    }
    await get('/staff/me/permissions', cookies.nobody)
      .expect(200)
      .expect({ permissions: [] });
  });

  it('shows orders by payment state and role, with one 404 for everything out of scope', async () => {
    const full = {
      scope: 'full',
      deliveryMethod: 'DELIVERY',
      productsTotalFils: '3000',
    };
    for (const key of ['owner', 'finance'] as const) {
      await get(`/staff/orders/${w.unpaid}`, cookies[key])
        .expect(200)
        .expect((r) => expect(r.body).toMatchObject(full));
      await get(`/staff/orders/${w.paid}`, cookies[key])
        .expect(200)
        .expect((r) => expect(r.body).toMatchObject(full));
    }
    await get(`/staff/orders/${w.unpaid}`, cookies.sales)
      .expect(404)
      .expect({ error: 'not_found' });
    await get(`/staff/orders/${w.paid}`, cookies.sales)
      .expect(200)
      .expect((r) => expect(r.body).toMatchObject(full));
    const warehouse = await get(
      `/staff/orders/${w.paid}`,
      cookies.keeper,
    ).expect(200);
    expect(warehouse.body).toEqual({
      scope: 'fulfilment',
      reference: expect.stringMatching(/^ST-/),
      items: [{ variantId: w.catalog.variant, sku: 'SKU-PERM', quantity: 2 }],
    });
    await get(`/staff/orders/${w.unpaid}`, cookies.keeper).expect(404);
    await get(`/staff/orders/${w.elsewhere}`, cookies.keeper).expect(404);
    await get(`/staff/orders/${randomUUID()}`, cookies.owner)
      .expect(404)
      .expect({ error: 'not_found' });
    await get('/staff/orders/not-a-uuid', cookies.owner).expect(404);
    await get(`/staff/orders/${w.paid}`, cookies.nobody)
      .expect(403)
      .expect({ error: 'forbidden' });
    await get(`/staff/orders/${w.paid}`).expect(401);
    const body = JSON.stringify(
      (await get(`/staff/orders/${w.paid}`, cookies.owner)).body,
    );
    expect(body).not.toMatch(/cost|96279|Block/);
  });

  it('decrypts contact data by role and payment state and records every view', async () => {
    const phone = '+962791234567';
    const address = 'Block 3, Street 7, House 12';
    const location = '29.3759,47.9774';
    const all = { phone, address, location };
    await get(`/staff/orders/${w.unpaid}/contact`, cookies.owner)
      .expect(200)
      .expect(all);
    await get(`/staff/orders/${w.paid}/contact`, cookies.owner)
      .expect(200)
      .expect(all);
    await get(`/staff/orders/${w.unpaid}/contact`, cookies.finance)
      .expect(200)
      .expect(all);
    await get(`/staff/orders/${w.paid}/contact`, cookies.finance)
      .expect(200)
      .expect({ phone });
    await get(`/staff/orders/${w.unpaid}/contact`, cookies.sales).expect(404);
    await get(`/staff/orders/${w.paid}/contact`, cookies.sales)
      .expect(200)
      .expect(all);
    await get(`/staff/orders/${w.paid}/contact`, cookies.keeper).expect(403);
    await get(`/staff/orders/${randomUUID()}/contact`, cookies.owner).expect(
      404,
    );
    const { rows } = await migrator.query<{
      actor_id: string;
      entity_id: string;
      details: { fields: string[] };
    }>(
      `SELECT actor_id, entity_id, details FROM app.audit_logs WHERE action = 'contact.view' AND entity_id = ANY($1) ORDER BY occurred_at, id`,
      [[w.unpaid, w.paid]],
    );
    expect(
      rows.map((r) => [r.actor_id, r.entity_id, r.details.fields]),
    ).toEqual([
      [w.owner, w.unpaid, ['address', 'location', 'phone']],
      [w.owner, w.paid, ['address', 'location', 'phone']],
      [w.finance, w.unpaid, ['address', 'location', 'phone']],
      [w.finance, w.paid, ['phone']],
      [w.sales, w.paid, ['address', 'location', 'phone']],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/96279|Block|29\.37/);
  });

  it('decides each contact field by its own permission and the payment state', async () => {
    const only = (...codes: string[]) =>
      new Set(codes) as Parameters<StaffOrdersService['contact']>[2];
    expect(
      await ordersService.contact(
        w.owner,
        w.unpaid,
        only('customers:read_location_unpaid', 'customers:read_phone_paid'),
      ),
    ).toEqual({
      address: 'Block 3, Street 7, House 12',
      location: '29.3759,47.9774',
    });
    expect(
      await ordersService.contact(
        w.owner,
        w.paid,
        only('customers:read_location_unpaid', 'customers:read_phone_paid'),
      ),
    ).toEqual({
      phone: '+962791234567',
    });
    expect(
      await ordersService.contact(
        w.owner,
        w.unpaid,
        only('customers:read_phone_paid', 'customers:read_location_paid'),
      ),
    ).toBeNull();
  });

  it('drops access as soon as a role is revoked', async () => {
    const temp = await staffUser();
    try {
      await grant(temp, w.roles.SALES, w.admin);
      const cookie = await signIn(temp);
      await get(`/staff/orders/${w.paid}`, cookie).expect(200);
      await migrator.query(
        `UPDATE app.user_roles SET revoked_at = now(), revoked_by = $2 WHERE user_id = $1`,
        [temp, w.admin],
      );
      await get(`/staff/orders/${w.paid}`, cookie).expect(401);
      expect([...(await authz.permissionsFor(temp))]).toEqual([]);
      await grant(temp, w.roles.WAREHOUSE_OPERATIONS, w.admin);
      expect((await authz.permissionsFor(temp)).has('stock:move')).toBe(true);
      await migrator.query(
        `UPDATE app.users SET status = 'DISABLED' WHERE id = $1`,
        [temp],
      );
      expect([...(await authz.permissionsFor(temp))]).toEqual([]);
    } finally {
      await migrator.query(
        'DELETE FROM app.security_events WHERE subject_user_id = $1',
        [temp],
      );
      await migrator.query('DELETE FROM app.user_sessions WHERE user_id = $1', [
        temp,
      ]);
      await migrator.query(
        'DELETE FROM app.staff_credentials WHERE user_id = $1',
        [temp],
      );
      await migrator.query('DELETE FROM app.user_roles WHERE user_id = $1', [
        temp,
      ]);
      await migrator.query('DELETE FROM app.users WHERE id = $1', [temp]);
    }
  });

  it('refuses account management without staff:manage before the database is reached', async () => {
    const before = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users`,
    );
    for (const key of ['finance', 'sales', 'keeper', 'nobody'] as const) {
      await request(app.getHttpServer())
        .post('/staff/accounts')
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .set('Cookie', cookies[key])
        .send(
          JSON.stringify({
            loginName: `x${randomBytes(3).toString('hex')}`,
            locale: 'en',
          }),
        )
        .expect(403)
        .expect({ error: 'forbidden' });
    }
    const after = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users`,
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });
});
