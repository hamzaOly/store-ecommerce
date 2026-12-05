import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  removePayments,
  verifyPayment,
  type Payment,
} from './payment-fixture.js';
import {
  createStoreOwner,
  removeStoreOwner,
  actAsKeeper,
  type StoreOwner,
} from './owner-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const RESERVE = `INSERT INTO app.stock_reservations (allocation_id, inventory_id, policy_id, quantity, expires_at, updated_at) VALUES ($1, $2, $3, $4, now(), now()) RETURNING id`;
const ALLOCATE = `INSERT INTO app.fulfillment_allocations (group_id, order_id, order_item_id, variant_id, source_type, inventory_id, quantity, updated_at) VALUES ($1, $2, $3, $4, 'WAREHOUSE', $5, $6, now()) RETURNING id`;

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

async function actor(
  client: pg.Client,
  user: string,
  local = true,
): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, $2)`, [
    user,
    local,
  ]);
}

type Shop = {
  admin: string;
  policy: string;
  category: string;
  product: string;
  variant: string;
  price: string;
  sku: string;
  warehouse: string;
  location: string;
  inventory: string;
};

async function shop(
  client: pg.Client,
  onHand: number,
  local = true,
  boss?: StoreOwner,
): Promise<Shop> {
  const t = tag();
  const admin = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
  await actor(client, boss?.owner ?? admin, local);
  const policy = await one(
    client,
    `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, 5, now() - interval '1 minute', $2) RETURNING id`,
    [randomInt(1, 2_000_000_000), boss?.owner ?? admin],
  );
  await actor(client, admin, local);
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
  const sku = `SKU-${t.toUpperCase()}`;
  const variant = await one(
    client,
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
    [product, sku],
  );
  const price = await one(
    client,
    `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
    [variant, admin],
  );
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
    [variant, location],
  );
  if (boss !== undefined) {
    await actAsKeeper(client, boss, location);
  }
  await client.query(
    `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
    [inventory, tag(), onHand, boss?.keeper ?? admin],
  );
  await actor(client, admin, local);
  return {
    admin,
    policy,
    category,
    product,
    variant,
    price,
    sku,
    warehouse,
    location,
    inventory,
  };
}

type Placed = {
  customer: string;
  phone: string;
  order: string;
  item: string;
  group: string;
  allocation: string;
};

async function place(
  client: pg.Client,
  s: Shop,
  itemQuantity: number,
  allocated: number = itemQuantity,
): Promise<Placed> {
  const customer = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
  );
  const phone = await one(
    client,
    `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now()) RETURNING id`,
    [customer, randomBytes(40), randomBytes(32)],
  );
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), customer, phone, Buffer.alloc(32), tag(), s.policy],
  );
  const version = await one(
    client,
    `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', $2) RETURNING id`,
    [order, itemQuantity * 1500],
  );
  const item = await one(
    client,
    `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', $5, 1500, $6) RETURNING id`,
    [version, s.variant, s.price, s.sku, itemQuantity, itemQuantity * 1500],
  );
  const group = await one(
    client,
    `INSERT INTO app.order_fulfillment_groups (order_id, source_type, warehouse_id, updated_at) VALUES ($1, 'WAREHOUSE', $2, now()) RETURNING id`,
    [order, s.warehouse],
  );
  const allocation = await one(client, ALLOCATE, [
    group,
    order,
    item,
    s.variant,
    s.inventory,
    allocated,
  ]);
  return { customer, phone, order, item, group, allocation };
}

function reserve(
  client: pg.Client,
  s: Shop,
  p: Placed,
  quantity: number,
): Promise<string> {
  return one(client, RESERVE, [p.allocation, s.inventory, s.policy, quantity]);
}

async function balance(
  client: pg.Client,
  inventory: string,
): Promise<{ on_hand: number; reserved: number }> {
  const { rows } = await client.query<{ on_hand: number; reserved: number }>(
    'SELECT on_hand, reserved FROM app.inventory WHERE id = $1',
    [inventory],
  );
  return rows[0];
}

async function holdingSum(
  client: pg.Client,
  inventory: string,
): Promise<number> {
  const { rows } = await client.query<{ total: number }>(
    `SELECT coalesce(sum(quantity), 0)::int AS total FROM app.stock_reservations WHERE inventory_id = $1 AND status IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION')`,
    [inventory],
  );
  return rows[0].total;
}

function state(query: Promise<unknown>): Promise<'waiting' | 'settled'> {
  return Promise.race([
    query.then(
      () => 'settled' as const,
      () => 'settled' as const,
    ),
    delay(300).then(() => 'waiting' as const),
  ]);
}

describe('stock reservation constraints and triggers (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('reserves stock with a RESERVE movement and policy expiry', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 3);
      const r = await reserve(owner, s, p, 3);
      expect(await balance(owner, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 3,
      });
      const { rows } = await owner.query<{ minutes: number; reason: string }>(
        `SELECT extract(epoch FROM (r.expires_at - r.created_at))::int / 60 AS minutes, m.reason FROM app.stock_reservations r JOIN app.stock_movements m ON m.reservation_id = r.id WHERE r.id = $1`,
        [r],
      );
      expect(rows).toEqual([{ minutes: 60, reason: 'RESERVE' }]);
    }));

  it('rejects a reservation beyond available stock', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 6);
      await rejects(owner, CHECK, RESERVE, [
        p.allocation,
        s.inventory,
        s.policy,
        6,
      ]);
      expect(await balance(owner, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 0,
      });
    }));

  it('extends only by one step within the policy bound', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 2);
      const r = await reserve(owner, s, p, 2);
      const extend = `UPDATE app.stock_reservations SET extension_count = extension_count + $2 WHERE id = $1`;
      await rejects(
        owner,
        CHECK,
        `UPDATE app.stock_reservations SET status = 'EXTENDED' WHERE id = $1`,
        [r],
      );
      await rejects(owner, CHECK, extend, [r, 2]);
      await owner.query(extend, [r, 1]);
      await owner.query(extend, [r, 1]);
      await rejects(owner, CHECK, extend, [r, 1]);
      const { rows } = await owner.query<{ status: string; minutes: number }>(
        'SELECT status, extract(epoch FROM (expires_at - created_at))::int / 60 AS minutes FROM app.stock_reservations WHERE id = $1',
        [r],
      );
      expect(rows[0]).toEqual({ status: 'EXTENDED', minutes: 120 });
    }));

  it('confirms only after verified payment and sells once', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 3);
      const r = await reserve(owner, s, p, 3);
      const confirm = `UPDATE app.stock_reservations SET status = 'CONFIRMED' WHERE id = $1`;
      await rejects(owner, CHECK, confirm, [r]);
      await verifyPayment(owner, p.order, 3 * 1500);
      await owner.query(confirm, [r]);
      expect(await balance(owner, s.inventory)).toEqual({
        on_hand: 2,
        reserved: 0,
      });
      await rejects(
        owner,
        CHECK,
        `UPDATE app.stock_reservations SET status = 'RELEASED' WHERE id = $1`,
        [r],
      );
      const { rows } = await owner.query<{ reason: string }>(
        'SELECT reason FROM app.stock_movements WHERE reservation_id = $1 ORDER BY created_at, reason',
        [r],
      );
      expect(rows.map((row) => row.reason).sort()).toEqual(['RESERVE', 'SALE']);
    }));

  it('keeps expired reconciliation holds until release', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 3);
      const r = await reserve(owner, s, p, 3);
      await owner.query(
        `UPDATE app.stock_reservations SET status = 'EXPIRED_RECONCILIATION' WHERE id = $1`,
        [r],
      );
      expect(await balance(owner, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 3,
      });
      await owner.query(
        `UPDATE app.stock_reservations SET status = 'RELEASED' WHERE id = $1`,
        [r],
      );
      expect(await balance(owner, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 0,
      });
    }));

  it('guards movements, allocations and holding uniqueness', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 5);
      const p = await place(owner, s, 3, 2);
      const r = await reserve(owner, s, p, 2);
      await rejects(
        owner,
        CHECK,
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id, reservation_id) VALUES ($1, $2, 'RESERVE', 0, 1, $3, $4)`,
        [s.inventory, tag(), s.admin, r],
      );
      await rejects(owner, CHECK, ALLOCATE, [
        p.group,
        p.order,
        p.item,
        s.variant,
        s.inventory,
        2,
      ]);
      const other = await shop(owner, 1);
      await rejects(owner, CHECK, ALLOCATE, [
        p.group,
        p.order,
        p.item,
        s.variant,
        other.inventory,
        1,
      ]);
      await rejects(owner, UNIQUE, RESERVE, [
        p.allocation,
        s.inventory,
        s.policy,
        2,
      ]);
      await rejects(
        owner,
        CHECK,
        `UPDATE app.fulfillment_allocations SET state = 'CANCELLED' WHERE id = $1`,
        [p.allocation],
      );
      await rejects(
        owner,
        CHECK,
        `INSERT INTO app.order_fulfillment_groups (order_id, source_type, warehouse_id, updated_at) VALUES ($1, 'SUPPLIER', NULL, now())`,
        [p.order],
      );
      await owner.query(`SELECT set_config('app.actor_id', '', true)`);
      const q = await place(owner, s, 1);
      await rejects(owner, CHECK, RESERVE, [
        q.allocation,
        s.inventory,
        s.policy,
        1,
      ]);
    }));

  it('reconciles reserved stock with holding reservations', () =>
    inRollback(owner, async () => {
      const s = await shop(owner, 10);
      const a = await place(owner, s, 2);
      const b = await place(owner, s, 3);
      const c = await place(owner, s, 1);
      const ra = await reserve(owner, s, a, 2);
      await reserve(owner, s, b, 3);
      const rc = await reserve(owner, s, c, 1);
      await owner.query(
        `UPDATE app.stock_reservations SET status = 'EXPIRED_RECONCILIATION' WHERE id = $1`,
        [ra],
      );
      await owner.query(
        `UPDATE app.stock_reservations SET status = 'RELEASED' WHERE id = $1`,
        [rc],
      );
      const { reserved } = await balance(owner, s.inventory);
      expect(reserved).toBe(5);
      expect(await holdingSum(owner, s.inventory)).toBe(reserved);
    }));
});

describe('store_app hold privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');
  const migrator = connect('store_migrator', 'pg_migrator_password');
  let boss: StoreOwner;

  beforeAll(async () => {
    await app.connect();
    await migrator.connect();
    boss = await createStoreOwner(migrator);
  });

  afterAll(async () => {
    await removeStoreOwner(migrator, boss);
    await migrator.end();
    await app.end();
  });

  it('reserves, extends and releases through granted paths only', () =>
    inRollback(app, async () => {
      const s = await shop(app, 5, true, boss);
      const p = await place(app, s, 2);
      const r = await reserve(app, s, p, 2);
      await app.query(
        'UPDATE app.stock_reservations SET extension_count = extension_count + 1 WHERE id = $1',
        [r],
      );
      await app.query(
        `UPDATE app.stock_reservations SET status = 'RELEASED' WHERE id = $1`,
        [r],
      );
      expect(await balance(app, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 0,
      });
    }));

  it.each([
    ['UPDATE app.stock_reservations SET quantity = 1', []],
    ['UPDATE app.stock_reservations SET expires_at = now()', []],
    ['UPDATE app.stock_reservations SET policy_id = NULL', []],
    ['DELETE FROM app.stock_reservations', []],
    ['UPDATE app.fulfillment_allocations SET quantity = 1', []],
    ['DELETE FROM app.fulfillment_allocations', []],
    ['UPDATE app.order_fulfillment_groups SET warehouse_id = NULL', []],
    ['DELETE FROM app.order_fulfillment_groups', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('stock reservations under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('lets a reservation of 3 succeed and a competing 4 fail with 5 available', async () => {
    await cleanup.query('BEGIN');
    const s = await shop(cleanup, 5, false);
    const first = await place(cleanup, s, 3);
    const second = await place(cleanup, s, 4);
    await cleanup.query('COMMIT');
    await actor(a, s.admin, false);
    await actor(b, s.admin, false);
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      await reserve(a, s, first, 3);
      const competing = reserve(b, s, second, 4);
      expect(await state(competing)).toBe('waiting');
      await a.query('COMMIT');
      await expect(competing).rejects.toMatchObject({ code: CHECK });
      expect(await balance(cleanup, s.inventory)).toEqual({
        on_hand: 5,
        reserved: 3,
      });
      expect(await holdingSum(cleanup, s.inventory)).toBe(3);
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await removeAll(cleanup, s, [first, second]);
    }
  });

  it('confirms one reservation once under concurrent confirmations', async () => {
    await cleanup.query('BEGIN');
    const s = await shop(cleanup, 5, false);
    const p = await place(cleanup, s, 3);
    const r = await reserve(cleanup, s, p, 3);
    const payment = await verifyPayment(cleanup, p.order, 3 * 1500);
    await cleanup.query('COMMIT');
    await actor(a, s.admin, false);
    await actor(b, s.admin, false);
    const confirm = `UPDATE app.stock_reservations SET status = 'CONFIRMED' WHERE id = $1`;
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      await a.query(confirm, [r]);
      const competing = b.query(confirm, [r]);
      expect(await state(competing)).toBe('waiting');
      await a.query('COMMIT');
      await competing;
      await b.query('COMMIT');
      expect(await balance(cleanup, s.inventory)).toEqual({
        on_hand: 2,
        reserved: 0,
      });
      const { rows } = await cleanup.query<{ sales: number }>(
        `SELECT count(*)::int AS sales FROM app.stock_movements WHERE reservation_id = $1 AND reason = 'SALE'`,
        [r],
      );
      expect(rows[0].sales).toBe(1);
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await removeAll(cleanup, s, [p], [payment]);
    }
  });
});

async function removeAll(
  cleanup: pg.Client,
  s: Shop,
  placed: Placed[],
  payments: Payment[] = [],
): Promise<void> {
  const orders = placed.map((p) => p.order);
  const users = [...placed.map((p) => p.customer), s.admin];
  const steps: [string, unknown[]][] = [
    ['DELETE FROM app.stock_movements WHERE inventory_id = $1', [s.inventory]],
    [
      'DELETE FROM app.stock_reservations WHERE inventory_id = $1',
      [s.inventory],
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
      'DELETE FROM app.order_items WHERE version_id IN (SELECT id FROM app.order_versions WHERE order_id = ANY($1))',
      [orders],
    ],
    ['DELETE FROM app.order_versions WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.order_status_events WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.sales_handoffs WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.payment_mismatches WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.financial_postings WHERE order_id = ANY($1) AND reversal_of IS NOT NULL',
      [orders],
    ],
    ['DELETE FROM app.financial_postings WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.wallet_credit_verifications WHERE order_id = ANY($1)',
      [orders],
    ],
    ['DELETE FROM app.outbox_events WHERE aggregate_id = ANY($1)', [orders]],
    ['DELETE FROM app.orders WHERE id = ANY($1)', [orders]],
    ['DELETE FROM app.order_policies WHERE id = $1', [s.policy]],
    ['DELETE FROM app.inventory WHERE id = $1', [s.inventory]],
    ['DELETE FROM app.inventory_locations WHERE id = $1', [s.location]],
    ['DELETE FROM app.warehouses WHERE id = $1', [s.warehouse]],
    ['DELETE FROM app.variant_prices WHERE id = $1', [s.price]],
    ['DELETE FROM app.product_variants WHERE id = $1', [s.variant]],
    ['DELETE FROM app.products WHERE id = $1', [s.product]],
    ['DELETE FROM app.categories WHERE id = $1', [s.category]],
    ['DELETE FROM app.user_phones WHERE user_id = ANY($1)', [users]],
    ['DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [users]],
    ['DELETE FROM app.users WHERE id = ANY($1)', [users]],
  ];
  for (const [sql, params] of steps) {
    await cleanup.query(sql, params);
  }
  await removePayments(cleanup, payments);
}
