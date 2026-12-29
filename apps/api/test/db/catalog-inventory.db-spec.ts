import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  actAsKeeper,
  createStoreOwner,
  removeStoreOwner,
  type StoreOwner,
} from './owner-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';

const MOVE = `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, $3, $4, $5, $6)`;
const PRICE = `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, $3, $4, $5)`;
const IMAGE = `INSERT INTO app.product_images (product_id, variant_id, object_key, position) VALUES ($1, $2, $3, 0)`;
const LOCATION_GRANT = `INSERT INTO app.user_location_grants (user_id, location_id, granted_by, revoked_by, revoked_at) VALUES ($1, $2, $3, $4, $5)`;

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

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

type Fixture = {
  user: string;
  category: string;
  product: string;
  variant: string;
  warehouse: string;
  location: string;
  inventory: string;
};

async function fixture(client: pg.Client): Promise<Fixture> {
  const t = tag();
  const user = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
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
  const variant = await one(
    client,
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
    [product, `SKU-${t.toUpperCase()}`],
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
  return { user, category, product, variant, warehouse, location, inventory };
}

async function removeFixture(client: pg.Client, f: Fixture): Promise<void> {
  await client.query(
    'DELETE FROM app.stock_movements WHERE inventory_id = $1',
    [f.inventory],
  );
  await client.query('DELETE FROM app.inventory WHERE id = $1', [f.inventory]);
  await client.query('DELETE FROM app.inventory_locations WHERE id = $1', [
    f.location,
  ]);
  await client.query('DELETE FROM app.warehouses WHERE id = $1', [f.warehouse]);
  await client.query('DELETE FROM app.product_variants WHERE id = $1', [
    f.variant,
  ]);
  await client.query('DELETE FROM app.products WHERE id = $1', [f.product]);
  await client.query('DELETE FROM app.categories WHERE id = $1', [f.category]);
  await client.query('DELETE FROM app.users WHERE id = $1', [f.user]);
}

async function onHand(client: pg.Client, inventory: string): Promise<number> {
  const { rows } = await client.query<{ on_hand: number }>(
    'SELECT on_hand FROM app.inventory WHERE id = $1',
    [inventory],
  );
  return rows[0].on_hand;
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

describe('catalog and inventory constraints (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('rejects self-parent and cycles, allows deep trees', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const child = await one(
        owner,
        `INSERT INTO app.categories (parent_id, slug, name_ar, name_en, updated_at) VALUES ($1, $2, 'ar', 'en', now()) RETURNING id`,
        [f.category, `c-${tag()}`],
      );
      const grandchild = await one(
        owner,
        `INSERT INTO app.categories (parent_id, slug, name_ar, name_en, updated_at) VALUES ($1, $2, 'ar', 'en', now()) RETURNING id`,
        [child, `c-${tag()}`],
      );
      await rejects(
        owner,
        CHECK,
        'UPDATE app.categories SET parent_id = id WHERE id = $1',
        [f.category],
      );
      await rejects(
        owner,
        CHECK,
        'UPDATE app.categories SET parent_id = $1 WHERE id = $2',
        [grandchild, f.category],
      );
    }));

  it('validates slugs, SKUs and attributes', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await rejects(
        owner,
        CHECK,
        'UPDATE app.products SET slug = $1 WHERE id = $2',
        ['Bad Slug', f.product],
      );
      await rejects(
        owner,
        CHECK,
        'UPDATE app.product_variants SET sku = $1 WHERE id = $2',
        ['bad', f.variant],
      );
      await rejects(
        owner,
        CHECK,
        `UPDATE app.product_variants SET attributes = '[]'::jsonb WHERE id = $1`,
        [f.variant],
      );
    }));

  it('rejects duplicate SKUs, slugs and location keys', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const other = await fixture(owner);
      await rejects(
        owner,
        UNIQUE,
        'UPDATE app.product_variants SET sku = (SELECT sku FROM app.product_variants WHERE id = $1) WHERE id = $2',
        [f.variant, other.variant],
      );
      await rejects(
        owner,
        UNIQUE,
        'UPDATE app.products SET slug = (SELECT slug FROM app.products WHERE id = $1) WHERE id = $2',
        [f.product, other.product],
      );
      await rejects(
        owner,
        UNIQUE,
        'UPDATE app.categories SET slug = (SELECT slug FROM app.categories WHERE id = $1) WHERE id = $2',
        [f.category, other.category],
      );
      await rejects(
        owner,
        UNIQUE,
        'UPDATE app.warehouses SET code = (SELECT code FROM app.warehouses WHERE id = $1) WHERE id = $2',
        [f.warehouse, other.warehouse],
      );
      await rejects(
        owner,
        UNIQUE,
        `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1')`,
        [f.warehouse],
      );
      await rejects(
        owner,
        UNIQUE,
        'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2)',
        [f.variant, f.location],
      );
    }));

  it('keeps separate balances per location for one variant', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const second = await one(
        owner,
        `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'B1') RETURNING id`,
        [f.warehouse],
      );
      const other = await one(
        owner,
        'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
        [f.variant, second],
      );
      await owner.query(MOVE, [f.inventory, tag(), 'INITIAL', 5, 0, f.user]);
      await owner.query(MOVE, [other, tag(), 'INITIAL', 2, 0, f.user]);
      await owner.query(MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        -1,
        0,
        f.user,
      ]);
      expect(await onHand(owner, f.inventory)).toBe(4);
      expect(await onHand(owner, other)).toBe(2);
      await rejects(owner, CHECK, MOVE, [
        other,
        tag(),
        'ADJUSTMENT',
        -3,
        0,
        f.user,
      ]);
      expect(await onHand(owner, other)).toBe(2);
    }));

  it('keeps image variants inside their product', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const other = await fixture(owner);
      await rejects(owner, FOREIGN_KEY, IMAGE, [
        f.product,
        other.variant,
        `img/${tag()}`,
      ]);
      await owner.query(IMAGE, [f.product, f.variant, `img/${tag()}`]);
      await owner.query(IMAGE, [f.product, null, `img/${tag()}`]);
    }));

  it('validates prices and their history key', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const from = new Date('2026-12-01T00:00:00Z');
      await rejects(owner, CHECK, PRICE, [f.variant, -1, 'JOD', from, f.user]);
      await rejects(owner, CHECK, PRICE, [
        f.variant,
        1000,
        'EUR',
        from,
        f.user,
      ]);
      await owner.query(PRICE, [f.variant, 1500, 'JOD', from, f.user]);
      await owner.query(PRICE, [f.variant, 2115, 'USD', from, f.user]);
      await rejects(owner, UNIQUE, PRICE, [
        f.variant,
        1750,
        'JOD',
        from,
        f.user,
      ]);
    }));

  it('requires warehouse readiness before activation', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const activate = `UPDATE app.warehouses SET status = 'ACTIVE' WHERE id = $1`;
      await rejects(owner, CHECK, activate, [f.warehouse]);
      await rejects(
        owner,
        CHECK,
        'UPDATE app.warehouses SET contact_phone = $1 WHERE id = $2',
        ['12345', f.warehouse],
      );
      await rejects(
        owner,
        CHECK,
        'UPDATE app.warehouses SET latitude = 29.3 WHERE id = $1',
        [f.warehouse],
      );
      await owner.query(
        `UPDATE app.warehouses SET address_text = 'synthetic', contact_phone = '+962790000000', contact_email = 'w@example.test' WHERE id = $1`,
        [f.warehouse],
      );
      await owner.query(activate, [f.warehouse]);
    }));

  it('applies stock movements to balances and never below zero', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await owner.query(MOVE, [f.inventory, tag(), 'INITIAL', 5, 0, f.user]);
      expect(await onHand(owner, f.inventory)).toBe(5);
      await owner.query(MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        -2,
        0,
        f.user,
      ]);
      expect(await onHand(owner, f.inventory)).toBe(3);
      await rejects(owner, CHECK, MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        -4,
        0,
        f.user,
      ]);
      expect(await onHand(owner, f.inventory)).toBe(3);
      await rejects(owner, CHECK, MOVE, [
        f.inventory,
        tag(),
        'RECEIPT',
        -1,
        0,
        f.user,
      ]);
      await rejects(owner, CHECK, MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        0,
        1,
        f.user,
      ]);
      await rejects(owner, CHECK, MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        0,
        0,
        f.user,
      ]);
      const key = tag();
      await owner.query(MOVE, [f.inventory, key, 'RECEIPT', 1, 0, f.user]);
      await rejects(owner, UNIQUE, MOVE, [
        f.inventory,
        key,
        'RECEIPT',
        1,
        0,
        f.user,
      ]);
    }));

  it('prevents self-grant and duplicate active location grants', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const admin = await one(
        owner,
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      );
      await rejects(owner, CHECK, LOCATION_GRANT, [
        admin,
        f.location,
        admin,
        null,
        null,
      ]);
      await owner.query(LOCATION_GRANT, [
        f.user,
        f.location,
        admin,
        null,
        null,
      ]);
      await rejects(owner, UNIQUE, LOCATION_GRANT, [
        f.user,
        f.location,
        admin,
        null,
        null,
      ]);
    }));
});

describe('store_app catalog and inventory privileges (db)', () => {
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

  async function refused(
    code: string,
    message: string,
    params: unknown[],
  ): Promise<void> {
    await app.query('SAVEPOINT probe');
    await expect(app.query(MOVE, params)).rejects.toMatchObject({
      code,
      message,
    });
    await app.query('ROLLBACK TO SAVEPOINT probe');
  }

  it('builds catalog and stock through granted paths only', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      await actAsKeeper(app, boss, f.location);
      await app.query(MOVE, [f.inventory, tag(), 'INITIAL', 5, 0, boss.keeper]);
      await app.query(MOVE, [f.inventory, tag(), 'RECEIPT', 2, 0, boss.keeper]);
      await app.query(MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        -1,
        0,
        boss.keeper,
      ]);
      expect(await onHand(app, f.inventory)).toBe(6);
      await app.query(
        `INSERT INTO app.categories (parent_id, slug, name_ar, name_en, updated_at) VALUES ($1, $2, 'ar', 'en', now())`,
        [f.category, `c-${tag()}`],
      );
    }));

  it('rejects manual stock movements without warehouse authority', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      const other = await fixture(app);
      await actAsKeeper(app, boss, f.location);
      await refused(CHECK, 'stock movement actor must be app.actor_id', [
        f.inventory,
        tag(),
        'INITIAL',
        5,
        0,
        f.user,
      ]);
      await refused(
        INSUFFICIENT_PRIVILEGE,
        'stock movement actor lacks a grant for the location',
        [other.inventory, tag(), 'INITIAL', 5, 0, boss.keeper],
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [f.user]);
      await refused(
        INSUFFICIENT_PRIVILEGE,
        'stock movement actor lacks a warehouse or store owner role',
        [f.inventory, tag(), 'ADJUSTMENT', 5, 0, f.user],
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        boss.owner,
      ]);
      await app.query(
        'UPDATE app.user_location_grants SET revoked_by = $1, revoked_at = now() WHERE user_id = $2 AND location_id = $3',
        [boss.owner, boss.keeper, f.location],
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        boss.keeper,
      ]);
      await refused(
        INSUFFICIENT_PRIVILEGE,
        'stock movement actor lacks a grant for the location',
        [f.inventory, tag(), 'RECEIPT', 5, 0, boss.keeper],
      );
    }));

  it.each([
    ['UPDATE app.inventory SET on_hand = 100', []],
    [
      'INSERT INTO app.inventory (variant_id, location_id, on_hand) VALUES (NULL, NULL, 5)',
      [],
    ],
    ['UPDATE app.stock_movements SET delta_on_hand = 1', []],
    ['DELETE FROM app.stock_movements', []],
    ['UPDATE app.variant_prices SET amount_fils = 0', []],
    ['UPDATE app.product_variants SET sku = $1', ['X']],
    ['DELETE FROM app.product_images', []],
    ['DELETE FROM app.variant_prices', []],
    ['DELETE FROM app.categories', []],
    ['DELETE FROM app.inventory', []],
    ['UPDATE app.warehouses SET code = $1', ['X']],
    ['UPDATE app.inventory_locations SET code = $1', ['X']],
    ['DELETE FROM app.user_location_grants', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('catalog and inventory under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('serializes concurrent stock decrements without a negative balance', async () => {
    const f = await fixture(cleanup);
    try {
      await cleanup.query(MOVE, [f.inventory, tag(), 'INITIAL', 5, 0, f.user]);
      await a.query('BEGIN');
      await b.query('BEGIN');
      await a.query(MOVE, [f.inventory, tag(), 'ADJUSTMENT', -3, 0, f.user]);
      const second = b.query(MOVE, [
        f.inventory,
        tag(),
        'ADJUSTMENT',
        -3,
        0,
        f.user,
      ]);
      expect(await state(second)).toBe('waiting');
      await a.query('COMMIT');
      await expect(second).rejects.toMatchObject({ code: CHECK });
      await b.query('ROLLBACK');
      expect(await onHand(cleanup, f.inventory)).toBe(2);
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await removeFixture(cleanup, f);
    }
  });

  it('serializes concurrent category moves without a cycle', async () => {
    const x = await one(
      cleanup,
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`c-${tag()}`],
    );
    const y = await one(
      cleanup,
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`c-${tag()}`],
    );
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      await a.query('UPDATE app.categories SET parent_id = $1 WHERE id = $2', [
        y,
        x,
      ]);
      const second = b.query(
        'UPDATE app.categories SET parent_id = $1 WHERE id = $2',
        [x, y],
      );
      expect(await state(second)).toBe('waiting');
      await a.query('COMMIT');
      await expect(second).rejects.toMatchObject({ code: CHECK });
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await cleanup.query('DELETE FROM app.categories WHERE id = $1', [x]);
      await cleanup.query('DELETE FROM app.categories WHERE id = $1', [y]);
    }
  });
});
