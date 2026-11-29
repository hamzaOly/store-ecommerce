import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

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
  return `KW-${part()}-${part()}`;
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
    '+96550000001',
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
): Promise<{ order: string; item: string }> {
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), y.customer, y.phone, randomBytes(32), `k-${tag()}`, y.policy],
  );
  const version = await one(
    client,
    `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', 3000) RETURNING id`,
    [order],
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
        '96550000001',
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

  it('records KWD costs in positive fils only', () =>
    inRollback(owner, async () => {
      const y = await yard(owner);
      await owner.query(COST, [y.offer, 1200, 'KWD', y.admin]);
      await rejects(owner, CHECK, COST, [y.offer, 0, 'KWD', y.admin]);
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
      await app.query(COST, [offer, 900, 'KWD', admin]);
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
