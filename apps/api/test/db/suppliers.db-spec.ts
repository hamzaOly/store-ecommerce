import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { verifyPayment } from './payment-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const SUPPLIER = `INSERT INTO app.suppliers (code, name_ar, name_en, contact_phone, contact_email, status, updated_at) VALUES ($1, $2, 'Supplier', $3, $4, $5, now()) RETURNING id`;
const OFFER = `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, max_quantity, active, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, now()) RETURNING id`;
const COST = `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, created_by) VALUES ($1, $2, $3, now(), $4)`;
const CHECKED = `INSERT INTO app.supplier_availability_checks (order_id, offer_id, requested_quantity, result, available_quantity, checked_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`;
const GROUP = `INSERT INTO app.order_fulfillment_groups (order_id, source_type, warehouse_id, supplier_id, updated_at) VALUES ($1, $2, $3, $4, now()) RETURNING id`;
const ALLOCATE = `INSERT INTO app.fulfillment_allocations (group_id, order_id, order_item_id, variant_id, source_type, inventory_id, offer_id, quantity, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now()) RETURNING id`;

function connect(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

const tag = (): string => randomBytes(4).toString('hex');

function reference(): string {
  const part = (): string =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      '',
    );
  return `ST-${part()}-${part()}`;
}

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

async function inRollback(
  client: pg.Client,
  body: () => Promise<void>,
): Promise<void> {
  await client.query('BEGIN');
  try {
    await body();
  } finally {
    await client.query('ROLLBACK');
  }
}

async function rejects(
  client: pg.Client,
  code: string,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

async function actor(client: pg.Client, user: string): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [user]);
}

async function staff(client: pg.Client): Promise<string> {
  return one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
}

async function grantRole(
  client: pg.Client,
  user: string,
  family: string,
  admin: string,
): Promise<void> {
  const role = await one(
    client,
    `INSERT INTO app.roles (code, family) VALUES ($1, $2) RETURNING id`,
    [`r_${tag()}`, family],
  );
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)`,
    [user, role, admin],
  );
}

type Yard = {
  admin: string;
  sales: string;
  finance: string;
  customer: string;
  phone: string;
  policy: string;
  variant: string;
  otherVariant: string;
  price: string;
  sku: string;
  warehouse: string;
  inventory: string;
  supplier: string;
  offer: string;
};

async function variant(
  client: pg.Client,
  product: string,
  admin: string,
): Promise<{ id: string; price: string; sku: string }> {
  const sku = `SKU-${tag().toUpperCase()}`;
  const id = await one(
    client,
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'HYBRID', now()) RETURNING id`,
    [product, sku],
  );
  const price = await one(
    client,
    `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
    [id, admin],
  );
  return { id, price, sku };
}

async function supplier(client: pg.Client, status = 'ACTIVE'): Promise<string> {
  return one(client, SUPPLIER, [
    `S-${tag()}`,
    'ar',
    '+962790000001',
    'supplier@example.com',
    status,
  ]);
}

async function yard(client: pg.Client): Promise<Yard> {
  const t = tag();
  const admin = await staff(client);
  await actor(client, admin);
  const sales = await staff(client);
  const finance = await staff(client);
  await grantRole(client, sales, 'SALES', admin);
  await grantRole(client, finance, 'FINANCE', admin);
  const customer = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
  );
  const phone = await one(
    client,
    `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now()) RETURNING id`,
    [customer, randomBytes(40), randomBytes(32)],
  );
  const policy = await one(
    client,
    `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, 5, now() - interval '1 minute', $2) RETURNING id`,
    [randomInt(1, 2_000_000_000), admin],
  );
  const category = await one(
    client,
    `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
    [`c-${t}`],
  );
  const product = await one(
    client,
    `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
    [category, `p-${t}`],
  );
  const main = await variant(client, product, admin);
  const other = await variant(client, product, admin);
  const warehouse = await one(
    client,
    `INSERT INTO app.warehouses (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
    [`W-${t.toUpperCase()}`],
  );
  const location = await one(
    client,
    `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
    [warehouse],
  );
  const inventory = await one(
    client,
    `INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id`,
    [main.id, location],
  );
  const source = await supplier(client);
  const offer = await one(client, OFFER, [
    source,
    main.id,
    `EXT-${t}`,
    3,
    1,
    null,
    true,
  ]);
  return {
    admin,
    sales,
    finance,
    customer,
    phone,
    policy,
    variant: main.id,
    otherVariant: other.id,
    price: main.price,
    sku: main.sku,
    warehouse,
    inventory,
    supplier: source,
    offer,
  };
}

async function placeOrder(
  client: pg.Client,
  y: Yard,
  delivery = false,
): Promise<{ order: string; item: string }> {
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), y.customer, y.phone, randomBytes(32), `k-${tag()}`, y.policy],
  );
  const version = await one(
    client,
    `INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, destination_country, products_total_fils) VALUES ($1, 1, $2::text::app.delivery_method, $3, $4, $5, CASE WHEN $2::text = 'DELIVERY' THEN 'DE' END, 3000) RETURNING id`,
    delivery
      ? [order, 'DELIVERY', randomBytes(40), 1, 'notice-v1']
      : [order, 'PICKUP', null, null, null],
  );
  const item = await one(
    client,
    `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 2, 1500, 3000) RETURNING id`,
    [version, y.variant, y.price, y.sku],
  );
  return { order, item };
}

describe('supplier, offer and cost constraints (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('accepts a supplier and rejects invalid ones', () =>
    inRollback(owner, async () => {
      const code = `S-${tag()}`;
      await owner.query(SUPPLIER, [code, 'ar', null, null, 'INACTIVE']);
      await rejects(owner, UNIQUE, SUPPLIER, [
        code,
        'ar',
        null,
        null,
        'ACTIVE',
      ]);
      await rejects(owner, CHECK, SUPPLIER, [
        `S-${tag()}`,
        '',
        null,
        null,
        'ACTIVE',
      ]);
      await rejects(owner, CHECK, SUPPLIER, [
        `S-${tag()}`,
        'ar',
        '962790000001',
        null,
        'ACTIVE',
      ]);
      await rejects(owner, CHECK, SUPPLIER, [
        `S-${tag()}`,
        'ar',
        null,
        'not-an-email',
        'ACTIVE',
      ]);
    }));

  it('keeps one offer per supplier variant and external SKU', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      await rejects(owner, UNIQUE, OFFER, [
        y.supplier,
        y.variant,
        `EXT-${tag()}`,
        3,
        1,
        null,
        true,
      ]);
      const { rows } = await owner.query<{ external_sku: string }>(
        'SELECT external_sku FROM app.supplier_offers WHERE id = $1',
        [y.offer],
      );
      await rejects(owner, UNIQUE, OFFER, [
        y.supplier,
        y.otherVariant,
        rows[0].external_sku,
        3,
        1,
        null,
        true,
      ]);
      await owner.query(OFFER, [
        y.supplier,
        y.otherVariant,
        `EXT-${tag()}`,
        0,
        2,
        5,
        false,
      ]);
    }));

  it.each([
    ['a negative lead time', -1, 1, null],
    ['a zero minimum', 3, 0, null],
    ['a maximum below the minimum', 3, 5, 4],
  ])(
    'rejects an offer with %s',
    (_label: string, lead: number, min: number, max: number | null) =>
      inRollback(owner, async () => {
        const y = await yard(owner);
        await rejects(owner, CHECK, OFFER, [
          y.supplier,
          y.otherVariant,
          `EXT-${tag()}`,
          lead,
          min,
          max,
          true,
        ]);
      }),
  );

  it('records JOD costs in positive fils only', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      await owner.query(COST, [y.offer, 1200, 'JOD', y.admin]);
      await rejects(owner, CHECK, COST, [y.offer, 0, 'JOD', y.admin]);
      await rejects(owner, CHECK, COST, [y.offer, 1200, 'USD', y.admin]);
    }));
});

describe('supplier availability checks (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('records Sales checks without touching inventory', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order } = await placeOrder(owner, y);
      await actor(owner, y.sales);
      await owner.query(CHECKED, [
        order,
        y.offer,
        2,
        'AVAILABLE',
        null,
        y.sales,
      ]);
      await owner.query(CHECKED, [order, y.offer, 2, 'PARTIAL', 1, y.sales]);
      await owner.query(CHECKED, [order, y.offer, 2, 'UNKNOWN', null, y.sales]);
      const { rows } = await owner.query<{
        fresh: boolean;
        on_hand: number;
        reserved: number;
      }>(
        `SELECT (SELECT bool_and(checked_at = now()::timestamptz(3)) FROM app.supplier_availability_checks WHERE order_id = $1) AS fresh, on_hand, reserved FROM app.inventory WHERE id = $2`,
        [order, y.inventory],
      );
      expect(rows[0]).toEqual({ fresh: true, on_hand: 0, reserved: 0 });
    }));

  it.each([
    ['a partial result without a quantity', 'PARTIAL', null],
    ['an available result with a quantity', 'AVAILABLE', 1],
    ['a partial quantity equal to the request', 'PARTIAL', 2],
    ['a zero partial quantity', 'PARTIAL', 0],
  ])(
    'rejects a check with %s',
    (_label: string, result: string, available: number | null) =>
      inRollback(owner, async () => {
        const y = await yard(owner);
        const { order } = await placeOrder(owner, y);
        await actor(owner, y.sales);
        await rejects(owner, CHECK, CHECKED, [
          order,
          y.offer,
          2,
          result,
          available,
          y.sales,
        ]);
      }),
  );

  it('rejects checks from non-Sales staff, another actor or a closed order', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order } = await placeOrder(owner, y);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, CHECKED, [
        order,
        y.offer,
        2,
        'AVAILABLE',
        null,
        y.finance,
      ]);
      await rejects(owner, CHECK, CHECKED, [
        order,
        y.offer,
        2,
        'AVAILABLE',
        null,
        y.sales,
      ]);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [order],
      );
      await actor(owner, y.sales);
      await rejects(owner, CHECK, CHECKED, [
        order,
        y.offer,
        2,
        'AVAILABLE',
        null,
        y.sales,
      ]);
    }));
});

describe('supplier-sourced fulfillment (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('allocates a mixed order to a warehouse and a supplier', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const store = await one(owner, GROUP, [
        order,
        'WAREHOUSE',
        y.warehouse,
        null,
      ]);
      const vendor = await one(owner, GROUP, [
        order,
        'SUPPLIER',
        null,
        y.supplier,
      ]);
      await owner.query(ALLOCATE, [
        store,
        order,
        item,
        y.variant,
        'WAREHOUSE',
        y.inventory,
        null,
        1,
      ]);
      await owner.query(ALLOCATE, [
        vendor,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        y.offer,
        1,
      ]);
      await rejects(owner, CHECK, ALLOCATE, [
        vendor,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        y.offer,
        1,
      ]);
    }));

  it.each([
    ['a supplier group with a warehouse', 'SUPPLIER', true, true],
    ['a supplier group without a supplier', 'SUPPLIER', false, false],
    ['a warehouse group with a supplier', 'WAREHOUSE', true, true],
  ])(
    'rejects %s',
    (
      _label: string,
      type: string,
      withWarehouse: boolean,
      withSupplier: boolean,
    ) =>
      inRollback(owner, async () => {
        const y = await yard(owner);
        const { order } = await placeOrder(owner, y);
        await rejects(owner, CHECK, GROUP, [
          order,
          type,
          withWarehouse ? y.warehouse : null,
          withSupplier ? y.supplier : null,
        ]);
      }),
  );

  it('rejects allocations whose source does not match', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const vendor = await one(owner, GROUP, [
        order,
        'SUPPLIER',
        null,
        y.supplier,
      ]);
      const row = (
        type: string,
        inventory: string | null,
        offer: string | null,
      ) => [vendor, order, item, y.variant, type, inventory, offer, 1];
      await rejects(owner, CHECK, ALLOCATE, row('SUPPLIER', y.inventory, null));
      await rejects(
        owner,
        CHECK,
        ALLOCATE,
        row('SUPPLIER', y.inventory, y.offer),
      );
      await rejects(
        owner,
        CHECK,
        ALLOCATE,
        row('WAREHOUSE', y.inventory, null),
      );
    }));

  it('requires an active offer of the active group supplier', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const vendor = await one(owner, GROUP, [
        order,
        'SUPPLIER',
        null,
        y.supplier,
      ]);
      const rival = await supplier(owner);
      const rivalOffer = await one(owner, OFFER, [
        rival,
        y.variant,
        `EXT-${tag()}`,
        3,
        1,
        null,
        true,
      ]);
      const row = (offer: string) => [
        vendor,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        offer,
        1,
      ];
      await rejects(owner, CHECK, ALLOCATE, row(rivalOffer));
      await owner.query(
        'UPDATE app.supplier_offers SET active = false, updated_at = now() WHERE id = $1',
        [y.offer],
      );
      await rejects(owner, CHECK, ALLOCATE, row(y.offer));
      await owner.query(
        'UPDATE app.supplier_offers SET active = true, updated_at = now() WHERE id = $1',
        [y.offer],
      );
      await owner.query(
        `UPDATE app.suppliers SET status = 'INACTIVE', updated_at = now() WHERE id = $1`,
        [y.supplier],
      );
      await rejects(owner, CHECK, ALLOCATE, row(y.offer));
    }));

  it('keeps the offer on the allocated variant', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const vendor = await one(owner, GROUP, [
        order,
        'SUPPLIER',
        null,
        y.supplier,
      ]);
      const otherOffer = await one(owner, OFFER, [
        y.supplier,
        y.otherVariant,
        `EXT-${tag()}`,
        3,
        1,
        null,
        true,
      ]);
      await rejects(owner, FOREIGN_KEY, ALLOCATE, [
        vendor,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        otherOffer,
        1,
      ]);
    }));

  it('never reserves warehouse stock for a supplier allocation', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const vendor = await one(owner, GROUP, [
        order,
        'SUPPLIER',
        null,
        y.supplier,
      ]);
      const allocation = await one(owner, ALLOCATE, [
        vendor,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        y.offer,
        1,
      ]);
      await owner.query('SAVEPOINT probe');
      await expect(
        owner.query(
          `INSERT INTO app.stock_reservations (allocation_id, inventory_id, policy_id, quantity, expires_at, updated_at) VALUES ($1, $2, $3, 1, now(), now())`,
          [allocation, y.inventory, y.policy],
        ),
      ).rejects.toHaveProperty('code');
      await owner.query('ROLLBACK TO SAVEPOINT probe');
      const { rows } = await owner.query<{ reserved: number }>(
        'SELECT reserved FROM app.inventory WHERE id = $1',
        [y.inventory],
      );
      expect(rows[0].reserved).toBe(0);
    }));

  it('allocates only items of the current order version', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      const v2 = await one(
        owner,
        `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils, consented_at) VALUES ($1, 2, 'PICKUP', 1500, now()) RETURNING id`,
        [order],
      );
      const current = await one(
        owner,
        `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 1, 1500, 1500) RETURNING id`,
        [v2, y.variant, y.price, y.sku],
      );
      const store = await one(owner, GROUP, [
        order,
        'WAREHOUSE',
        y.warehouse,
        null,
      ]);
      const row = (orderItem: string) => [
        store,
        order,
        orderItem,
        y.variant,
        'WAREHOUSE',
        y.inventory,
        null,
        1,
      ];
      await rejects(owner, CHECK, ALLOCATE, row(item));
      await owner.query(ALLOCATE, row(current));
    }));
});

describe('store_app supplier privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it('maintains suppliers and offers through granted columns', () =>
    inRollback(app, async () => {
      const admin = await staff(app);
      const source = await supplier(app, 'INACTIVE');
      await app.query(
        `UPDATE app.suppliers SET status = 'ACTIVE', name_en = 'Renamed', updated_at = now() WHERE id = $1`,
        [source],
      );
      const category = await one(
        app,
        `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
        [`c-${tag()}`],
      );
      const product = await one(
        app,
        `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
        [category, `p-${tag()}`],
      );
      await actor(app, admin);
      const v = await variant(app, product, admin);
      const offer = await one(app, OFFER, [
        source,
        v.id,
        `EXT-${tag()}`,
        3,
        1,
        null,
        false,
      ]);
      await app.query(
        'UPDATE app.supplier_offers SET active = true, lead_time_days = 5, updated_at = now() WHERE id = $1',
        [offer],
      );
      await app.query(COST, [offer, 900, 'JOD', admin]);
    }));

  it.each([
    ['UPDATE app.suppliers SET code = $1', ['x']],
    ['DELETE FROM app.suppliers', []],
    ['UPDATE app.supplier_offers SET supplier_id = NULL', []],
    ['UPDATE app.supplier_offers SET variant_id = NULL', []],
    ['UPDATE app.supplier_offers SET external_sku = $1', ['x']],
    ['DELETE FROM app.supplier_offers', []],
    ['UPDATE app.supplier_offer_costs SET cost_fils = 1', []],
    ['DELETE FROM app.supplier_offer_costs', []],
    ['UPDATE app.supplier_availability_checks SET result = $1', ['UNKNOWN']],
    ['DELETE FROM app.supplier_availability_checks', []],
    ['UPDATE app.order_fulfillment_groups SET supplier_id = NULL', []],
    ['UPDATE app.fulfillment_allocations SET offer_id = NULL', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

const PO = `INSERT INTO app.supplier_purchase_orders (supplier_id, order_id, group_id, merchant_reference, status, created_by, updated_at) VALUES ($1, $2, $3, $4, 'CONFIRMED', $5, now()) RETURNING id`;
const PO_ITEM = `INSERT INTO app.supplier_purchase_order_items (purchase_order_id, allocation_id, offer_id, quantity, unit_cost_fils) VALUES ($1, $2, $3, $4, 1) RETURNING id`;
const CONFIRM = `INSERT INTO app.supplier_confirmations (purchase_order_item_id, accepted_quantity, confirmed_unit_cost_fils, evidence_reference, confirmed_by) VALUES ($1, $2, 1200, 'WhatsApp note', $3)`;
const FAILURE = `INSERT INTO app.supplier_failures (purchase_order_item_id, reason, affected_quantity, evidence_reference, recorded_by) VALUES ($1, $2, $3, 'Phone call', $4)`;

type Procurement = {
  order: string;
  item: string;
  group: string;
  allocations: string[];
};

async function procure(
  client: pg.Client,
  y: Yard,
  paid = true,
  delivery = false,
): Promise<Procurement> {
  const { order, item } = await placeOrder(client, y, delivery);
  const group = await one(client, GROUP, [order, 'SUPPLIER', null, y.supplier]);
  const allocations: string[] = [];
  for (let n = 0; n < 2; n += 1) {
    allocations.push(
      await one(client, ALLOCATE, [
        group,
        order,
        item,
        y.variant,
        'SUPPLIER',
        null,
        y.offer,
        1,
      ]),
    );
  }
  await client.query(
    `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, created_by) VALUES ($1, 1100, 'JOD', now() - interval '1 day', $2), ($1, 1200, 'JOD', now() - interval '1 hour', $2), ($1, 9900, 'JOD', now() + interval '1 day', $2)`,
    [y.offer, y.admin],
  );
  if (paid) {
    await verifyPayment(client, order, 3000);
  }
  await actor(client, y.sales);
  return { order, item, group, allocations };
}

async function poStatus(client: pg.Client, po: string): Promise<string> {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status::text FROM app.supplier_purchase_orders WHERE id = $1',
    [po],
  );
  return rows[0].status;
}

describe('supplier purchase orders (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('opens a purchase order only for a paid order and its supplier group', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const unpaid = await procure(owner, y, false);
      await rejects(owner, CHECK, PO, [
        y.supplier,
        unpaid.order,
        unpaid.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const p = await procure(owner, y);
      const rival = await supplier(owner);
      await rejects(owner, CHECK, PO, [
        rival,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const store = await one(owner, GROUP, [
        p.order,
        'WAREHOUSE',
        y.warehouse,
        null,
      ]);
      await rejects(owner, CHECK, PO, [
        y.supplier,
        p.order,
        store,
        `PO-${tag()}`,
        y.sales,
      ]);
      const ref = `PO-${tag()}`;
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        ref,
        y.sales,
      ]);
      expect(await poStatus(owner, po)).toBe('AWAITING_CONFIRMATION');
      await rejects(owner, UNIQUE, PO, [
        y.supplier,
        p.order,
        p.group,
        ref,
        y.sales,
      ]);
      await rejects(owner, CHECK, PO, [
        y.supplier,
        p.order,
        p.group,
        ' PO-1',
        y.sales,
      ]);
    }));

  it('rejects purchase orders from non-Sales staff or another actor', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      await rejects(owner, CHECK, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.finance,
      ]);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.finance,
      ]);
    }));

  it('snapshots the current valid cost on each item', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const item = await one(owner, PO_ITEM, [
        po,
        p.allocations[0],
        y.offer,
        1,
      ]);
      const { rows } = await owner.query<{ cost: string; currency: string }>(
        'SELECT unit_cost_fils::text AS cost, currency FROM app.supplier_purchase_order_items WHERE id = $1',
        [item],
      );
      expect(rows[0]).toEqual({ cost: '1200', currency: 'JOD' });
      await rejects(owner, UNIQUE, PO_ITEM, [po, p.allocations[0], y.offer, 1]);
    }));

  it('rejects items outside the supplier allocation or without a cost', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      await rejects(owner, CHECK, PO_ITEM, [po, p.allocations[0], y.offer, 2]);
      await rejects(owner, CHECK, PO_ITEM, [po, p.allocations[0], y.offer, 0]);
      const otherOffer = await one(owner, OFFER, [
        y.supplier,
        y.otherVariant,
        `EXT-${tag()}`,
        3,
        1,
        null,
        true,
      ]);
      await rejects(owner, CHECK, PO_ITEM, [
        po,
        p.allocations[0],
        otherOffer,
        1,
      ]);
      await owner.query(
        `UPDATE app.fulfillment_allocations SET state = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [p.allocations[1]],
      );
      const store = await one(owner, GROUP, [
        p.order,
        'WAREHOUSE',
        y.warehouse,
        null,
      ]);
      const stock = await one(owner, ALLOCATE, [
        store,
        p.order,
        p.item,
        y.variant,
        'WAREHOUSE',
        y.inventory,
        null,
        1,
      ]);
      await rejects(owner, CHECK, PO_ITEM, [po, stock, y.offer, 1]);
      await rejects(owner, CHECK, PO_ITEM, [po, p.allocations[1], y.offer, 1]);
      await owner.query(
        'DELETE FROM app.supplier_offer_costs WHERE offer_id = $1',
        [y.offer],
      );
      await rejects(owner, CHECK, PO_ITEM, [po, p.allocations[0], y.offer, 1]);
    }));

  it('derives the purchase order status from item confirmations', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const open = async (): Promise<{ po: string; items: string[] }> => {
        const po = await one(owner, PO, [
          y.supplier,
          p.order,
          p.group,
          `PO-${tag()}`,
          y.sales,
        ]);
        const items = [
          await one(owner, PO_ITEM, [po, p.allocations[0], y.offer, 1]),
          await one(owner, PO_ITEM, [po, p.allocations[1], y.offer, 1]),
        ];
        return { po, items };
      };
      const full = await open();
      await owner.query(CONFIRM, [full.items[0], 1, y.sales]);
      expect(await poStatus(owner, full.po)).toBe('AWAITING_CONFIRMATION');
      await owner.query(CONFIRM, [full.items[1], 1, y.sales]);
      expect(await poStatus(owner, full.po)).toBe('CONFIRMED');
      await rejects(owner, UNIQUE, CONFIRM, [full.items[1], 1, y.sales]);
      await rejects(owner, CHECK, PO_ITEM, [
        full.po,
        p.allocations[0],
        y.offer,
        1,
      ]);
      const partial = await open();
      await owner.query(CONFIRM, [partial.items[0], 1, y.sales]);
      await owner.query(CONFIRM, [partial.items[1], 0, y.sales]);
      expect(await poStatus(owner, partial.po)).toBe('PARTIAL');
      const rejected = await open();
      await owner.query(CONFIRM, [rejected.items[0], 0, y.sales]);
      await owner.query(CONFIRM, [rejected.items[1], 0, y.sales]);
      expect(await poStatus(owner, rejected.po)).toBe('REJECTED');
    }));

  it('rejects invalid confirmations and direct derived statuses', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const item = await one(owner, PO_ITEM, [
        po,
        p.allocations[0],
        y.offer,
        1,
      ]);
      await rejects(owner, CHECK, CONFIRM, [item, 2, y.sales]);
      await rejects(owner, CHECK, CONFIRM, [item, -1, y.sales]);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, CONFIRM, [
        item,
        1,
        y.finance,
      ]);
      const set = `UPDATE app.supplier_purchase_orders SET status = $2, updated_at = now() WHERE id = $1`;
      for (const status of ['CONFIRMED', 'PARTIAL', 'REJECTED']) {
        await rejects(owner, CHECK, set, [po, status]);
      }
      await owner.query(set, [po, 'ESCALATED']);
      await rejects(owner, CHECK, set, [po, 'AWAITING_CONFIRMATION']);
      await owner.query(set, [po, 'UNKNOWN']);
    }));

  it('records supplier failures as evidence', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const item = await one(owner, PO_ITEM, [
        po,
        p.allocations[0],
        y.offer,
        1,
      ]);
      await owner.query(FAILURE, [item, 'STOCK_REJECTED', 1, y.sales]);
      await owner.query(FAILURE, [item, 'TIMEOUT', 1, y.sales]);
      await rejects(owner, CHECK, FAILURE, [item, 'TIMEOUT', 2, y.sales]);
      await rejects(owner, CHECK, FAILURE, [item, 'TIMEOUT', 0, y.sales]);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, FAILURE, [
        item,
        'TIMEOUT',
        1,
        y.finance,
      ]);
      const { rows } = await owner.query<{ fresh: boolean }>(
        `SELECT bool_and(recorded_at = now()::timestamptz(3)) AS fresh FROM app.supplier_failures WHERE purchase_order_item_id = $1`,
        [item],
      );
      expect(rows[0].fresh).toBe(true);
    }));
});

describe('store_app procurement privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it.each([
    ['UPDATE app.supplier_purchase_orders SET merchant_reference = $1', ['x']],
    ['DELETE FROM app.supplier_purchase_orders', []],
    ['UPDATE app.supplier_purchase_order_items SET quantity = 1', []],
    ['DELETE FROM app.supplier_purchase_order_items', []],
    ['UPDATE app.supplier_confirmations SET accepted_quantity = 1', []],
    ['DELETE FROM app.supplier_confirmations', []],
    ['UPDATE app.supplier_failures SET affected_quantity = 1', []],
    ['DELETE FROM app.supplier_failures', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

const RECEIVE = `INSERT INTO app.supplier_receipts (purchase_order_item_id, received_quantity, evidence_reference, received_by) VALUES ($1, $2, 'Delivery note', $3)`;
const SHIP = `INSERT INTO app.shipments (order_id, delivery_method, carrier_name, tracking_reference, status, created_by, updated_at) VALUES ($1, $2, $3, $4, 'DELIVERED', $5, now()) RETURNING id`;
const SHIP_ITEM = `INSERT INTO app.shipment_items (shipment_id, allocation_id, quantity) VALUES ($1, $2, $3)`;
const TRACK = `INSERT INTO app.tracking_events (shipment_id, status, event_reference, occurred_at, recorded_by) VALUES ($1, $2, $3, now() + $4::interval, $5)`;

type Delivered = Procurement & { items: string[] };

async function confirmed(
  client: pg.Client,
  y: Yard,
  delivery = false,
): Promise<Delivered> {
  const p = await procure(client, y, true, delivery);
  const po = await one(client, PO, [
    y.supplier,
    p.order,
    p.group,
    `PO-${tag()}`,
    y.sales,
  ]);
  const items: string[] = [];
  for (const allocation of p.allocations) {
    items.push(await one(client, PO_ITEM, [po, allocation, y.offer, 1]));
  }
  for (const item of items) {
    await client.query(CONFIRM, [item, 1, y.sales]);
  }
  return { ...p, items };
}

async function shipmentStatus(
  client: pg.Client,
  shipment: string,
): Promise<string> {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status::text FROM app.shipments WHERE id = $1',
    [shipment],
  );
  return rows[0].status;
}

describe('supplier receipts (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('receives up to the confirmed quantity only', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y);
      await owner.query(RECEIVE, [d.items[0], 1, y.sales]);
      await rejects(owner, CHECK, RECEIVE, [d.items[0], 1, y.sales]);
      await rejects(owner, CHECK, RECEIVE, [d.items[1], 0, y.sales]);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, RECEIVE, [
        d.items[1],
        1,
        y.finance,
      ]);
    }));

  it('rejects receipts before a supplier confirmation', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const p = await procure(owner, y);
      const po = await one(owner, PO, [
        y.supplier,
        p.order,
        p.group,
        `PO-${tag()}`,
        y.sales,
      ]);
      const item = await one(owner, PO_ITEM, [
        po,
        p.allocations[0],
        y.offer,
        1,
      ]);
      await rejects(owner, CHECK, RECEIVE, [item, 1, y.sales]);
    }));
});

describe('shipments and tracking (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('opens shipments only after the Sales handoff with the order method', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const unpaid = await procure(owner, y, false);
      await rejects(owner, CHECK, SHIP, [
        unpaid.order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      const d = await confirmed(owner, y);
      await rejects(owner, CHECK, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        null,
        y.sales,
      ]);
      await rejects(owner, CHECK, SHIP, [
        d.order,
        'PICKUP',
        'Carrier',
        null,
        y.sales,
      ]);
      const shipment = await one(owner, SHIP, [
        d.order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      expect(await shipmentStatus(owner, shipment)).toBe('PREPARING');
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, SHIP, [
        d.order,
        'PICKUP',
        null,
        null,
        y.finance,
      ]);
    }));

  it('ships supplier items only after they are received', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y);
      const shipment = await one(owner, SHIP, [
        d.order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      await rejects(owner, CHECK, SHIP_ITEM, [shipment, d.allocations[0], 1]);
      await owner.query(RECEIVE, [d.items[0], 1, y.sales]);
      await owner.query(SHIP_ITEM, [shipment, d.allocations[0], 1]);
      await rejects(owner, CHECK, SHIP_ITEM, [shipment, d.allocations[0], 1]);
      const second = await one(owner, SHIP, [
        d.order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      await rejects(owner, CHECK, SHIP_ITEM, [second, d.allocations[0], 1]);
      await rejects(owner, CHECK, SHIP_ITEM, [second, d.allocations[1], 0]);
    }));

  it('ships warehouse items only after the reservation is sold', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const { order, item } = await placeOrder(owner, y);
      await owner.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', 5, 0, $3)`,
        [y.inventory, `init-${tag()}`, y.admin],
      );
      const store = await one(owner, GROUP, [
        order,
        'WAREHOUSE',
        y.warehouse,
        null,
      ]);
      const allocation = await one(owner, ALLOCATE, [
        store,
        order,
        item,
        y.variant,
        'WAREHOUSE',
        y.inventory,
        null,
        2,
      ]);
      const reservation = await one(
        owner,
        `INSERT INTO app.stock_reservations (allocation_id, inventory_id, policy_id, quantity, expires_at, updated_at) VALUES ($1, $2, $3, 2, now(), now()) RETURNING id`,
        [allocation, y.inventory, y.policy],
      );
      await verifyPayment(owner, order, 3000);
      await actor(owner, y.sales);
      const shipment = await one(owner, SHIP, [
        order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      await rejects(owner, CHECK, SHIP_ITEM, [shipment, allocation, 2]);
      await owner.query(
        `UPDATE app.stock_reservations SET status = 'CONFIRMED' WHERE id = $1`,
        [reservation],
      );
      await rejects(owner, CHECK, SHIP_ITEM, [shipment, allocation, 3]);
      await owner.query(SHIP_ITEM, [shipment, allocation, 1]);
      await rejects(owner, UNIQUE, SHIP_ITEM, [shipment, allocation, 1]);
    }));

  it('follows carrier delivery transitions and a repeat attempt', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y, true);
      await owner.query(RECEIVE, [d.items[0], 1, y.sales]);
      const shipment = await one(owner, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        null,
        y.sales,
      ]);
      const track = (status: string, ref: string | null = null) => [
        shipment,
        status,
        ref,
        '-1 second',
        y.sales,
      ];
      await rejects(owner, CHECK, TRACK, track('HANDED_OFF'));
      await owner.query(SHIP_ITEM, [shipment, d.allocations[0], 1]);
      await rejects(owner, CHECK, TRACK, track('DELIVERED'));
      await owner.query(TRACK, track('HANDED_OFF', 'E-1'));
      await rejects(owner, CHECK, SHIP_ITEM, [shipment, d.allocations[1], 1]);
      await owner.query(TRACK, track('FAILED'));
      await owner.query(TRACK, track('HANDED_OFF', 'E-2'));
      await rejects(owner, UNIQUE, TRACK, track('DELIVERED', 'E-2'));
      await owner.query(TRACK, track('DELIVERED', 'E-3'));
      expect(await shipmentStatus(owner, shipment)).toBe('DELIVERED');
      await rejects(owner, CHECK, TRACK, track('FAILED'));
      await rejects(
        owner,
        CHECK,
        `UPDATE app.shipments SET status = 'PREPARING', updated_at = now() WHERE id = $1`,
        [shipment],
      );
    }));

  it('releases quantity after a returned shipment', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y, true);
      await owner.query(RECEIVE, [d.items[0], 1, y.sales]);
      const first = await one(owner, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        null,
        y.sales,
      ]);
      await owner.query(SHIP_ITEM, [first, d.allocations[0], 1]);
      for (const status of ['HANDED_OFF', 'FAILED', 'RETURNED']) {
        await owner.query(TRACK, [first, status, null, '-1 second', y.sales]);
      }
      const second = await one(owner, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        null,
        y.sales,
      ]);
      await owner.query(SHIP_ITEM, [second, d.allocations[0], 1]);
    }));

  it('collects a pickup in one step and rejects invalid tracking', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y);
      await owner.query(RECEIVE, [d.items[0], 1, y.sales]);
      const shipment = await one(owner, SHIP, [
        d.order,
        'PICKUP',
        null,
        null,
        y.sales,
      ]);
      await owner.query(SHIP_ITEM, [shipment, d.allocations[0], 1]);
      await rejects(owner, CHECK, TRACK, [
        shipment,
        'HANDED_OFF',
        null,
        '-1 second',
        y.sales,
      ]);
      await rejects(owner, CHECK, TRACK, [
        shipment,
        'DELIVERED',
        null,
        '1 minute',
        y.sales,
      ]);
      await rejects(owner, CHECK, TRACK, [
        shipment,
        'DELIVERED',
        '',
        '-1 second',
        y.sales,
      ]);
      await actor(owner, y.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, TRACK, [
        shipment,
        'DELIVERED',
        null,
        '-1 second',
        y.finance,
      ]);
      await actor(owner, y.sales);
      await owner.query(TRACK, [
        shipment,
        'DELIVERED',
        null,
        '-1 second',
        y.sales,
      ]);
      expect(await shipmentStatus(owner, shipment)).toBe('DELIVERED');
    }));

  it('keeps carrier tracking references unique and trimmed', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      const d = await confirmed(owner, y, true);
      const first = await one(owner, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        'TRK-1',
        y.sales,
      ]);
      await rejects(owner, UNIQUE, SHIP, [
        d.order,
        'DELIVERY',
        'Carrier',
        'TRK-1',
        y.sales,
      ]);
      await owner.query(SHIP, [d.order, 'DELIVERY', 'Other', 'TRK-1', y.sales]);
      await rejects(
        owner,
        CHECK,
        `UPDATE app.shipments SET tracking_reference = ' TRK-2', updated_at = now() WHERE id = $1`,
        [first],
      );
      await owner.query(
        `UPDATE app.shipments SET tracking_reference = 'TRK-2', updated_at = now() WHERE id = $1`,
        [first],
      );
    }));
});

describe('store_app shipment privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it.each([
    ['UPDATE app.supplier_receipts SET received_quantity = 1', []],
    ['DELETE FROM app.supplier_receipts', []],
    ['UPDATE app.shipments SET order_id = NULL', []],
    ['UPDATE app.shipments SET delivery_method = $1', ['PICKUP']],
    ['DELETE FROM app.shipments', []],
    ['UPDATE app.shipment_items SET quantity = 1', []],
    ['DELETE FROM app.shipment_items', []],
    ['UPDATE app.tracking_events SET status = $1', ['DELIVERED']],
    ['DELETE FROM app.tracking_events', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

async function removeYard(
  client: pg.Client,
  y: Yard,
  orders: string[],
): Promise<void> {
  const rows = async <T extends pg.QueryResultRow>(
    sql: string,
    params: unknown[],
  ): Promise<T[]> => (await client.query<T>(sql, params)).rows;
  const fixture = await rows<{
    finance: string;
    granter: string;
    wallet: string;
  }>(
    'SELECT DISTINCT v.verified_by AS finance, w.created_by AS granter, w.id AS wallet FROM app.wallet_credit_verifications v JOIN app.wallet_methods w ON w.id = v.wallet_method_id WHERE v.order_id = ANY($1)',
    [orders],
  );
  const users = [
    y.admin,
    y.sales,
    y.finance,
    y.customer,
    ...fixture.flatMap((f) => [f.finance, f.granter]),
  ];
  const roles = (
    await rows<{ role_id: string }>(
      'SELECT role_id FROM app.user_roles WHERE user_id = ANY($1)',
      [users],
    )
  ).map((r) => r.role_id);
  const products = await rows<{ id: string; category_id: string }>(
    'SELECT DISTINCT p.id, p.category_id FROM app.products p JOIN app.product_variants v ON v.product_id = p.id WHERE v.id = ANY($1)',
    [[y.variant, y.otherVariant]],
  );
  const shipments = 'SELECT id FROM app.shipments WHERE order_id = ANY($1)';
  const poItems =
    'SELECT i.id FROM app.supplier_purchase_order_items i JOIN app.supplier_purchase_orders o ON o.id = i.purchase_order_id WHERE o.order_id = ANY($1)';
  const steps: [string, unknown[]][] = [
    [
      `DELETE FROM app.tracking_events WHERE shipment_id IN (${shipments})`,
      [orders],
    ],
    [
      `DELETE FROM app.shipment_items WHERE shipment_id IN (${shipments})`,
      [orders],
    ],
    ['DELETE FROM app.shipments WHERE order_id = ANY($1)', [orders]],
    [
      `DELETE FROM app.supplier_receipts WHERE purchase_order_item_id IN (${poItems})`,
      [orders],
    ],
    [
      `DELETE FROM app.supplier_failures WHERE purchase_order_item_id IN (${poItems})`,
      [orders],
    ],
    [
      `DELETE FROM app.supplier_confirmations WHERE purchase_order_item_id IN (${poItems})`,
      [orders],
    ],
    [
      `DELETE FROM app.supplier_purchase_order_items WHERE id IN (${poItems})`,
      [orders],
    ],
    [
      'DELETE FROM app.supplier_purchase_orders WHERE order_id = ANY($1)',
      [orders],
    ],
    ['DELETE FROM app.sales_link_events WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.sales_handoffs WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.payment_mismatches WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.underpayment_notices WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.financial_postings WHERE order_id = ANY($1) AND reversal_of IS NOT NULL',
      [orders],
    ],
    ['DELETE FROM app.financial_postings WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.wallet_credit_verifications WHERE order_id = ANY($1)',
      [orders],
    ],
    ['DELETE FROM app.order_status_events WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.stock_movements WHERE inventory_id = $1', [y.inventory]],
    [
      'DELETE FROM app.stock_reservations WHERE inventory_id = $1',
      [y.inventory],
    ],
    [
      'DELETE FROM app.fulfillment_allocations WHERE order_id = ANY($1)',
      [orders],
    ],
    [
      'DELETE FROM app.order_fulfillment_groups WHERE order_id = ANY($1)',
      [orders],
    ],
    [
      'DELETE FROM app.supplier_availability_checks WHERE order_id = ANY($1)',
      [orders],
    ],
    [
      'DELETE FROM app.order_items WHERE version_id IN (SELECT id FROM app.order_versions WHERE order_id = ANY($1))',
      [orders],
    ],
    ['DELETE FROM app.order_versions WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.outbox_events WHERE aggregate_id = ANY($1)', [orders]],
    ['DELETE FROM app.orders WHERE id = ANY($1)', [orders]],
    ['DELETE FROM app.order_policies WHERE id = $1', [y.policy]],
    ['DELETE FROM app.user_phones WHERE id = $1', [y.phone]],
    [
      'DELETE FROM app.supplier_offer_costs WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE supplier_id = $1)',
      [y.supplier],
    ],
    ['DELETE FROM app.supplier_offers WHERE supplier_id = $1', [y.supplier]],
    ['DELETE FROM app.suppliers WHERE id = $1', [y.supplier]],
    ['DELETE FROM app.inventory WHERE id = $1', [y.inventory]],
    [
      'DELETE FROM app.inventory_locations WHERE warehouse_id = $1',
      [y.warehouse],
    ],
    ['DELETE FROM app.warehouses WHERE id = $1', [y.warehouse]],
    [
      'DELETE FROM app.variant_prices WHERE variant_id = ANY($1)',
      [[y.variant, y.otherVariant]],
    ],
    [
      'DELETE FROM app.product_variants WHERE id = ANY($1)',
      [[y.variant, y.otherVariant]],
    ],
    [
      'DELETE FROM app.products WHERE id = ANY($1)',
      [products.map((p) => p.id)],
    ],
    [
      'DELETE FROM app.categories WHERE id = ANY($1)',
      [products.map((p) => p.category_id)],
    ],
    [
      'DELETE FROM app.wallet_methods WHERE id = ANY($1)',
      [fixture.map((f) => f.wallet)],
    ],
    ['DELETE FROM app.user_roles WHERE user_id = ANY($1)', [users]],
    ['DELETE FROM app.roles WHERE id = ANY($1)', [roles]],
    ['DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [users]],
    ['DELETE FROM app.users WHERE id = ANY($1)', [users]],
  ];
  for (const [sql, params] of steps) {
    await client.query(sql, params);
  }
}

describe('fulfillment under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  async function race(
    y: Yard,
    first: [string, unknown[]],
    second: [string, unknown[]],
  ): Promise<string | undefined> {
    await a.query('BEGIN');
    await actor(a, y.sales);
    await a.query(...first);
    await b.query('BEGIN');
    await actor(b, y.sales);
    let done = false;
    const result = b.query(...second).then(
      () => {
        done = true;
        return 'ok';
      },
      (error: { code?: string }) => {
        done = true;
        return error.code;
      },
    );
    await delay(200);
    expect(done).toBe(false);
    await a.query('COMMIT');
    const outcome = await result;
    await b.query('ROLLBACK');
    return outcome;
  }

  async function count(sql: string, params: unknown[]): Promise<number> {
    const { rows } = await cleanup.query<{ n: number }>(sql, params);
    return rows[0].n;
  }

  it('accepts one of two concurrent receipts of one item', async () => {
    await cleanup.query('BEGIN');
    const y = await yard(cleanup);
    const d = await confirmed(cleanup, y, true);
    await cleanup.query('COMMIT');
    try {
      expect(
        await race(
          y,
          [RECEIVE, [d.items[0], 1, y.sales]],
          [RECEIVE, [d.items[0], 1, y.sales]],
        ),
      ).toBe(CHECK);
      expect(
        await count(
          'SELECT count(*)::int AS n FROM app.supplier_receipts WHERE purchase_order_item_id = $1',
          [d.items[0]],
        ),
      ).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeYard(cleanup, y, [d.order]);
    }
  });

  it('ships one received unit once under concurrent shipment items', async () => {
    await cleanup.query('BEGIN');
    const y = await yard(cleanup);
    const d = await confirmed(cleanup, y, true);
    await cleanup.query(RECEIVE, [d.items[0], 1, y.sales]);
    const s1 = await one(cleanup, SHIP, [
      d.order,
      'DELIVERY',
      'Carrier',
      null,
      y.sales,
    ]);
    const s2 = await one(cleanup, SHIP, [
      d.order,
      'DELIVERY',
      'Carrier',
      null,
      y.sales,
    ]);
    await cleanup.query('COMMIT');
    try {
      expect(
        await race(
          y,
          [SHIP_ITEM, [s1, d.allocations[0], 1]],
          [SHIP_ITEM, [s2, d.allocations[0], 1]],
        ),
      ).toBe(CHECK);
      expect(
        await count(
          'SELECT count(*)::int AS n FROM app.shipment_items WHERE allocation_id = $1',
          [d.allocations[0]],
        ),
      ).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeYard(cleanup, y, [d.order]);
    }
  });

  it('applies one of two concurrent handoff events', async () => {
    await cleanup.query('BEGIN');
    const y = await yard(cleanup);
    const d = await confirmed(cleanup, y, true);
    await cleanup.query(RECEIVE, [d.items[0], 1, y.sales]);
    const shipment = await one(cleanup, SHIP, [
      d.order,
      'DELIVERY',
      'Carrier',
      null,
      y.sales,
    ]);
    await cleanup.query(SHIP_ITEM, [shipment, d.allocations[0], 1]);
    await cleanup.query('COMMIT');
    const event: [string, unknown[]] = [
      TRACK,
      [shipment, 'HANDED_OFF', null, '-1 second', y.sales],
    ];
    try {
      expect(await race(y, event, event)).toBe(CHECK);
      expect(
        await count(
          'SELECT count(*)::int AS n FROM app.tracking_events WHERE shipment_id = $1',
          [shipment],
        ),
      ).toBe(1);
      const { rows } = await cleanup.query<{ status: string }>(
        'SELECT status::text FROM app.shipments WHERE id = $1',
        [shipment],
      );
      expect(rows[0].status).toBe('HANDED_OFF');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeYard(cleanup, y, [d.order]);
    }
  });
});
