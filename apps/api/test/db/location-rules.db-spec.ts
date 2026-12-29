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
const MOVE = `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, $3, $4, 0, $5)`;
const LOCATION_STATUS =
  'UPDATE app.inventory_locations SET status = $1 WHERE id = $2';
const WAREHOUSE_STATUS = 'UPDATE app.warehouses SET status = $1 WHERE id = $2';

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
  message: string,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({
    code: CHECK,
    message: expect.stringContaining(message) as unknown,
  });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

type Fixture = {
  category: string;
  product: string;
  variant: string;
  warehouse: string;
  location: string;
  inventory: string;
};

async function fixture(client: pg.Client): Promise<Fixture> {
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
  const variant = await one(
    client,
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
    [product, `SKU-${t.toUpperCase()}`],
  );
  const warehouse = await one(
    client,
    `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'addr', '+962790000000', 'w@example.test', 'ACTIVE', now()) RETURNING id`,
    [`W-${t.toUpperCase()}`],
  );
  const location = await one(
    client,
    `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
    [warehouse],
  );
  const inventory = await one(
    client,
    'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
    [variant, location],
  );
  return { category, product, variant, warehouse, location, inventory };
}

describe('location stock rules (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  let boss: StoreOwner;

  beforeAll(async () => {
    await owner.connect();
    boss = await createStoreOwner(owner);
  });

  afterAll(async () => {
    await removeStoreOwner(owner, boss);
    await owner.end();
  });

  const receive = async (f: Fixture, quantity: number) => {
    await actAsKeeper(owner, boss, f.location);
    await owner.query(MOVE, [
      f.inventory,
      `op-${tag()}`,
      'RECEIPT',
      quantity,
      boss.keeper,
    ]);
  };

  it('refuses to deactivate a location or warehouse that holds stock', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await receive(f, 3);
      await rejects(owner, 'location still holds stock', LOCATION_STATUS, [
        'INACTIVE',
        f.location,
      ]);
      await rejects(owner, 'warehouse still holds stock', WAREHOUSE_STATUS, [
        'INACTIVE',
        f.warehouse,
      ]);
    }));

  it('deactivates and reactivates once the stock is gone', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await receive(f, 3);
      await owner.query(MOVE, [
        f.inventory,
        `op-${tag()}`,
        'ADJUSTMENT',
        -3,
        boss.keeper,
      ]);
      await owner.query(LOCATION_STATUS, ['INACTIVE', f.location]);
      await owner.query(WAREHOUSE_STATUS, ['INACTIVE', f.warehouse]);
      await owner.query(WAREHOUSE_STATUS, ['ACTIVE', f.warehouse]);
      await owner.query(LOCATION_STATUS, ['ACTIVE', f.location]);
    }));

  it('refuses incoming stock at an inactive location but allows a write-off', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await receive(f, 4);
      await owner.query(MOVE, [
        f.inventory,
        `op-${tag()}`,
        'ADJUSTMENT',
        -4,
        boss.keeper,
      ]);
      await owner.query(LOCATION_STATUS, ['INACTIVE', f.location]);
      await rejects(owner, 'location is not active', MOVE, [
        f.inventory,
        `op-${tag()}`,
        'RECEIPT',
        1,
        boss.keeper,
      ]);
      await rejects(owner, 'location is not active', MOVE, [
        f.inventory,
        `op-${tag()}`,
        'ADJUSTMENT',
        1,
        boss.keeper,
      ]);
    }));

  it('does not block a no-change status update or an unrelated column', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await receive(f, 2);
      await owner.query(LOCATION_STATUS, ['ACTIVE', f.location]);
      await owner.query(WAREHOUSE_STATUS, ['ACTIVE', f.warehouse]);
      await owner.query(
        "UPDATE app.warehouses SET name_en = 'renamed' WHERE id = $1",
        [f.warehouse],
      );
    }));

  it('waits for a concurrent receipt before deactivating', async () => {
    const a = connect('store_migrator', 'pg_migrator_password');
    const b = connect('store_migrator', 'pg_migrator_password');
    await a.connect();
    await b.connect();
    const f = await fixture(owner);
    try {
      await a.query('BEGIN');
      await actAsKeeper(a, boss, f.location);
      await a.query(MOVE, [
        f.inventory,
        `op-${tag()}`,
        'RECEIPT',
        5,
        boss.keeper,
      ]);
      await b.query('BEGIN');
      const change = b.query(LOCATION_STATUS, ['INACTIVE', f.location]);
      const early = await Promise.race([
        change.then(
          () => 'done' as const,
          () => 'done' as const,
        ),
        delay(400).then(() => 'waiting' as const),
      ]);
      expect(early).toBe('waiting');
      await a.query('COMMIT');
      await expect(change).rejects.toMatchObject({ code: CHECK });
      await b.query('ROLLBACK');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await a.end();
      await b.end();
      await owner.query(
        'DELETE FROM app.stock_movements WHERE inventory_id = $1',
        [f.inventory],
      );
      await owner.query(
        'DELETE FROM app.user_location_grants WHERE user_id = $1',
        [boss.keeper],
      );
      await owner.query('DELETE FROM app.inventory WHERE id = $1', [
        f.inventory,
      ]);
      await owner.query('DELETE FROM app.inventory_locations WHERE id = $1', [
        f.location,
      ]);
      await owner.query('DELETE FROM app.warehouses WHERE id = $1', [
        f.warehouse,
      ]);
      await owner.query('DELETE FROM app.product_variants WHERE id = $1', [
        f.variant,
      ]);
      await owner.query('DELETE FROM app.products WHERE id = $1', [f.product]);
      await owner.query('DELETE FROM app.categories WHERE id = $1', [
        f.category,
      ]);
    }
  });
});
