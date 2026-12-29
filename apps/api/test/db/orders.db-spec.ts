import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { verifyPayment } from './payment-fixture.js';
import {
  createStoreOwner,
  removeStoreOwner,
  type StoreOwner,
} from './owner-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';
const NO_POLICY = '00000000-0000-7000-8000-000000000000';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const USER = `INSERT INTO app.users (kind, locale, updated_at) VALUES ($1, 'en', now()) RETURNING id`;
const PHONE = `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, CASE WHEN $4::boolean THEN now() END) RETURNING id`;
const POLICY = `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, $2, now() - interval '1 minute', $3) RETURNING id`;
const ORDER = `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`;
const VERSION = `INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, products_total_fils, consented_at, destination_country) VALUES ($1, $2, $3::text::app.delivery_method, $4, $5, $6, $7, $8, CASE WHEN $3::text = 'DELIVERY' THEN 'DE' END) RETURNING id`;
const ITEM = `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', $5, $6, $7)`;
const CART = `INSERT INTO app.carts (user_id, capability_hash, expires_at, updated_at) VALUES ($1, $2, $3, now()) RETURNING id`;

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

async function rejectsAtCommit(
  client: pg.Client,
  body: () => Promise<void>,
): Promise<void> {
  await client.query('SAVEPOINT deferred');
  await body();
  await expect(
    client.query('SET CONSTRAINTS ALL IMMEDIATE'),
  ).rejects.toMatchObject({ code: CHECK });
  await client.query('ROLLBACK TO SAVEPOINT deferred');
  await client.query('SET CONSTRAINTS ALL DEFERRED');
}

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

type Base = {
  admin: string;
  customer: string;
  phone: string;
  blindIndex: Buffer;
  policy: string | null;
};

async function base(
  client: pg.Client,
  maxOpen: number | null = 5,
  creator?: string,
): Promise<Base> {
  const admin = await one(client, USER, ['STAFF']);
  const customer = await one(client, USER, ['CUSTOMER']);
  const blindIndex = randomBytes(32);
  const phone = await one(client, PHONE, [
    customer,
    randomBytes(40),
    blindIndex,
    true,
  ]);
  if (creator !== undefined) {
    await client.query(`SELECT set_config('app.actor_id', $1, true)`, [
      creator,
    ]);
  }
  const policy =
    maxOpen === null
      ? null
      : await one(client, POLICY, [
          randomInt(1, 2_000_000_000),
          maxOpen,
          creator ?? admin,
        ]);
  if (creator !== undefined) {
    await client.query(`SELECT set_config('app.actor_id', $1, true)`, [admin]);
  }
  return { admin, customer, phone, blindIndex, policy };
}

type Item = { variant: string; price: string; sku: string };

async function catalogItem(client: pg.Client, admin: string): Promise<Item> {
  const t = tag();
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
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [admin]);
  const price = await one(
    client,
    `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
    [variant, admin],
  );
  return { variant, price, sku };
}

function createOrder(
  client: pg.Client,
  b: Base,
  phone: string = b.phone,
  user: string = b.customer,
): Promise<string> {
  return one(client, ORDER, [
    reference(),
    user,
    phone,
    Buffer.alloc(32),
    tag(),
    b.policy ?? NO_POLICY,
  ]);
}

function pickupVersion(
  client: pg.Client,
  order: string,
  number: number,
  total: number,
  consentedAt: Date | null = null,
): Promise<string> {
  return one(client, VERSION, [
    order,
    number,
    'PICKUP',
    null,
    null,
    null,
    total,
    consentedAt,
  ]);
}

async function addItem(
  client: pg.Client,
  version: string,
  item: Item,
  quantity: number,
  unit: number,
): Promise<void> {
  await client.query(ITEM, [
    version,
    item.variant,
    item.price,
    item.sku,
    quantity,
    unit,
    quantity * unit,
  ]);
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

describe('order constraints and triggers (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('snapshots the verified phone, applies the policy and records history', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const order = await createOrder(owner, b);
      const { rows } = await owner.query<{
        phone_blind_index: Buffer;
        policy_id: string;
      }>('SELECT phone_blind_index, policy_id FROM app.orders WHERE id = $1', [
        order,
      ]);
      expect(rows[0].phone_blind_index.equals(b.blindIndex)).toBe(true);
      expect(rows[0].policy_id).toBe(b.policy);
      await owner.query(`SELECT set_config('app.actor_id', $1, true)`, [
        b.admin,
      ]);
      await owner.query(
        `UPDATE app.orders SET payment_status = 'AWAITING_TRANSFER' WHERE id = $1`,
        [order],
      );
      const events = await owner.query<{
        domain: string;
        from_status: string | null;
        to_status: string;
        actor_id: string | null;
      }>(
        'SELECT domain, from_status, to_status, actor_id FROM app.order_status_events WHERE order_id = $1',
        [order],
      );
      expect(events.rowCount).toBe(5);
      expect(events.rows).toContainEqual({
        domain: 'PAYMENT',
        from_status: 'AWAITING_WALLET_INSTRUCTIONS',
        to_status: 'AWAITING_TRANSFER',
        actor_id: b.admin,
      });
    }));

  it('rejects unverified or foreign phones and a missing policy', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const unverified = await one(owner, PHONE, [
        b.customer,
        randomBytes(40),
        randomBytes(32),
        false,
      ]);
      await rejects(owner, CHECK, ORDER, [
        reference(),
        b.customer,
        unverified,
        Buffer.alloc(32),
        tag(),
        b.policy,
      ]);
      const other = await base(owner, null);
      await rejects(owner, CHECK, ORDER, [
        reference(),
        b.customer,
        other.phone,
        Buffer.alloc(32),
        tag(),
        b.policy,
      ]);
    }));

  it('rejects an order when no policy is active', () =>
    inRollback(owner, async () => {
      await owner.query(
        'UPDATE app.order_policies SET active_from = now() + interval $$1 day$$',
      );
      const b = await base(owner, null);
      await rejects(owner, CHECK, ORDER, [
        reference(),
        b.customer,
        b.phone,
        Buffer.alloc(32),
        tag(),
        NO_POLICY,
      ]);
    }));

  it('enforces the open order limit per user', () =>
    inRollback(owner, async () => {
      const b = await base(owner, 1);
      const first = await createOrder(owner, b);
      await rejects(owner, CHECK, ORDER, [
        reference(),
        b.customer,
        b.phone,
        Buffer.alloc(32),
        tag(),
        b.policy,
      ]);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
        [first],
      );
      await createOrder(owner, b);
    }));

  it('keeps cancelled and closed orders final', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const cancelled = await createOrder(owner, b);
      const closed = await createOrder(owner, b);
      const set = `UPDATE app.orders SET status = $1 WHERE id = $2`;
      await owner.query(set, ['CANCELLED', cancelled]);
      await owner.query(set, ['CLOSED', closed]);
      await rejects(owner, CHECK, set, ['OPEN', cancelled]);
      await rejects(owner, CHECK, set, ['CLOSED', cancelled]);
      await rejects(owner, CHECK, set, ['OPEN', closed]);
      await rejects(owner, CHECK, set, ['CANCELLED', closed]);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [cancelled],
      );
    }));

  it('validates references and checkout idempotency', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      await rejects(owner, CHECK, ORDER, [
        'ST-ILOU-1234',
        b.customer,
        b.phone,
        Buffer.alloc(32),
        tag(),
        b.policy,
      ]);
      const ref = reference();
      const key = tag();
      await owner.query(ORDER, [
        ref,
        b.customer,
        b.phone,
        Buffer.alloc(32),
        key,
        b.policy,
      ]);
      await rejects(owner, UNIQUE, ORDER, [
        reference(),
        b.customer,
        b.phone,
        Buffer.alloc(32),
        key,
        b.policy,
      ]);
      await rejects(owner, UNIQUE, ORDER, [
        ref,
        b.customer,
        b.phone,
        Buffer.alloc(32),
        tag(),
        b.policy,
      ]);
    }));

  it('checks version delivery fields, consent, sequence and payment state', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const item = await catalogItem(owner, b.admin);
      const order = await createOrder(owner, b);
      await rejects(owner, CHECK, VERSION, [
        order,
        1,
        'PICKUP',
        randomBytes(40),
        1,
        null,
        0,
        null,
      ]);
      await rejects(owner, CHECK, VERSION, [
        order,
        1,
        'DELIVERY',
        randomBytes(40),
        1,
        null,
        0,
        null,
      ]);
      await rejects(owner, CHECK, VERSION, [
        order,
        2,
        'PICKUP',
        null,
        null,
        null,
        0,
        new Date(),
      ]);
      const v1 = await pickupVersion(owner, order, 1, 3000);
      await addItem(owner, v1, item, 2, 1500);
      await rejects(owner, CHECK, VERSION, [
        order,
        2,
        'PICKUP',
        null,
        null,
        null,
        3000,
        null,
      ]);
      await verifyPayment(owner, order, 3000);
      await rejects(owner, CHECK, VERSION, [
        order,
        2,
        'PICKUP',
        null,
        null,
        null,
        3000,
        new Date(),
      ]);
    }));

  it('checks item totals at commit', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const item = await catalogItem(owner, b.admin);
      const order = await createOrder(owner, b);
      await rejects(owner, CHECK, ITEM, [
        NO_POLICY,
        item.variant,
        item.price,
        item.sku,
        2,
        1500,
        2999,
      ]);
      await rejectsAtCommit(owner, async () => {
        const v = await pickupVersion(owner, order, 1, 3000);
        await addItem(owner, v, item, 1, 1500);
      });
      await rejectsAtCommit(owner, async () => {
        await pickupVersion(owner, order, 1, 0);
      });
      const v = await pickupVersion(owner, order, 1, 3000);
      await addItem(owner, v, item, 2, 1500);
      await owner.query('SET CONSTRAINTS ALL IMMEDIATE');
    }));

  it('validates carts and cascades their items', () =>
    inRollback(owner, async () => {
      const b = await base(owner);
      const item = await catalogItem(owner, b.admin);
      const later = new Date(Date.now() + 3_600_000);
      await rejects(owner, CHECK, CART, [b.customer, randomBytes(32), later]);
      await rejects(owner, CHECK, CART, [null, randomBytes(16), later]);
      await rejects(owner, CHECK, CART, [null, randomBytes(32), null]);
      const cart = await one(owner, CART, [null, randomBytes(32), later]);
      await rejects(
        owner,
        CHECK,
        'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 0, now())',
        [cart, item.variant],
      );
      await owner.query(
        'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 2, now())',
        [cart, item.variant],
      );
      await rejects(
        owner,
        UNIQUE,
        'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 1, now())',
        [cart, item.variant],
      );
      await owner.query('DELETE FROM app.carts WHERE id = $1', [cart]);
      const left = await owner.query(
        'SELECT 1 FROM app.cart_items WHERE cart_id = $1',
        [cart],
      );
      expect(left.rowCount).toBe(0);
    }));
});

describe('store_app order privileges (db)', () => {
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

  it('creates and progresses an order through granted paths only', () =>
    inRollback(app, async () => {
      const b = await base(app, 5, boss.owner);
      const item = await catalogItem(app, b.admin);
      const order = await createOrder(app, b);
      const v = await pickupVersion(app, order, 1, 1500);
      await addItem(app, v, item, 1, 1500);
      await app.query('SET CONSTRAINTS ALL IMMEDIATE');
      await app.query('SAVEPOINT payment');
      await expect(
        app.query(
          `UPDATE app.orders SET payment_status = 'AWAITING_TRANSFER' WHERE id = $1`,
          [order],
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await app.query('ROLLBACK TO SAVEPOINT payment');
      const events = await app.query(
        'SELECT 1 FROM app.order_status_events WHERE order_id = $1',
        [order],
      );
      expect(events.rowCount).toBe(4);
      await app.query(
        'INSERT INTO app.order_delivery_locations (order_id, location_ciphertext, key_version, recorded_by) VALUES ($1, $2, 1, $3)',
        [order, randomBytes(40), b.admin],
      );
      const cart = await one(app, CART, [b.customer, null, null]);
      await app.query('DELETE FROM app.carts WHERE id = $1', [cart]);
    }));

  it.each([
    ['UPDATE app.order_versions SET products_total_fils = 0', []],
    ['UPDATE app.order_items SET quantity = 1', []],
    ['DELETE FROM app.orders', []],
    ['UPDATE app.orders SET reference = $1', ['ST-0000-0000']],
    ['UPDATE app.orders SET user_id = NULL', []],
    [
      `INSERT INTO app.order_status_events (order_id, domain, to_status) VALUES (gen_random_uuid(), 'ORDER', 'OPEN')`,
      [],
    ],
    ['UPDATE app.order_status_events SET to_status = $1', ['X']],
    ['DELETE FROM app.order_status_events', []],
    ['UPDATE app.order_policies SET max_open_orders_per_user = 99', []],
    ['DELETE FROM app.order_policies', []],
    ['UPDATE app.order_delivery_locations SET key_version = 2', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('orders under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('serializes the open order limit for one user', async () => {
    const setup = await base(cleanup, 1);
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      await createOrder(a, setup);
      const second = createOrder(b, setup);
      expect(await state(second)).toBe('waiting');
      await a.query('COMMIT');
      await expect(second).rejects.toMatchObject({ code: CHECK });
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await cleanup.query(
        'DELETE FROM app.order_status_events WHERE order_id IN (SELECT id FROM app.orders WHERE user_id = $1)',
        [setup.customer],
      );
      await cleanup.query(
        'DELETE FROM app.outbox_events WHERE aggregate_id IN (SELECT id FROM app.orders WHERE user_id = $1)',
        [setup.customer],
      );
      await cleanup.query('DELETE FROM app.orders WHERE user_id = $1', [
        setup.customer,
      ]);
      await cleanup.query('DELETE FROM app.order_policies WHERE id = $1', [
        setup.policy,
      ]);
      await cleanup.query('DELETE FROM app.user_phones WHERE id = $1', [
        setup.phone,
      ]);
      await cleanup.query('DELETE FROM app.users WHERE id = ANY($1)', [
        [setup.customer, setup.admin],
      ]);
    }
  });
});
