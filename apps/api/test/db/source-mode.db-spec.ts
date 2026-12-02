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
const MOVE = `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, $3, $4, $5, $6)`;
const OFFER = `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, max_quantity, active, updated_at) VALUES ($1, $2, $3, 2, 1, NULL, $4, now())`;
const SET_MODE =
  'UPDATE app.product_variants SET fulfillment_mode = $1 WHERE id = $2';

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
  code: string,
  message: string,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({
    code,
    message: expect.stringContaining(message) as unknown,
  });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

type Fixture = {
  category: string;
  product: string;
  variant: string;
  supplier: string;
  warehouse: string;
  location: string;
};

async function fixture(
  client: pg.Client,
  mode: 'WAREHOUSE' | 'DROPSHIPPING' | 'HYBRID',
): Promise<Fixture> {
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
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, $3, now()) RETURNING id`,
    [product, `SKU-${t.toUpperCase()}`, mode],
  );
  const supplier = await one(
    client,
    `INSERT INTO app.suppliers (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
    [`SUP-${t}`],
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
  return { category, product, variant, supplier, warehouse, location };
}

const stock = (client: pg.Client, f: Fixture): Promise<string> =>
  one(
    client,
    'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
    [f.variant, f.location],
  );

const offer = (
  client: pg.Client,
  f: Fixture,
  active: boolean,
): Promise<string> =>
  one(client, `${OFFER} RETURNING id`, [
    f.supplier,
    f.variant,
    `X-${tag()}`,
    active,
  ]);

describe('source mode integrity (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  const app = connect('store_app', 'pg_app_password');
  let boss: StoreOwner;

  beforeAll(async () => {
    await owner.connect();
    await app.connect();
    boss = await createStoreOwner(owner);
  });

  afterAll(async () => {
    await removeStoreOwner(owner, boss);
    await app.end();
    await owner.end();
  });

  it('refuses an active supplier offer on a warehouse variant', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner, 'WAREHOUSE');
      await rejects(
        owner,
        CHECK,
        'warehouse variant cannot have an active supplier offer',
        `${OFFER} RETURNING id`,
        [f.supplier, f.variant, `X-${tag()}`, true],
      );
      const inactive = await offer(owner, f, false);
      await rejects(
        owner,
        CHECK,
        'warehouse variant cannot have an active supplier offer',
        'UPDATE app.supplier_offers SET active = true WHERE id = $1',
        [inactive],
      );
    }));

  it('allows offers on dropshipping and hybrid variants', () =>
    inRollback(owner, async () => {
      for (const mode of ['DROPSHIPPING', 'HYBRID'] as const) {
        const f = await fixture(owner, mode);
        const active = await offer(owner, f, true);
        await owner.query(
          'UPDATE app.supplier_offers SET active = false WHERE id = $1',
          [active],
        );
        await owner.query(
          'UPDATE app.supplier_offers SET active = true WHERE id = $1',
          [active],
        );
      }
    }));

  it('refuses stock for a dropshipping variant', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner, 'DROPSHIPPING');
      await rejects(
        owner,
        CHECK,
        'dropshipping variant cannot hold stock',
        'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2)',
        [f.variant, f.location],
      );
    }));

  it('refuses a movement on a row whose variant became dropshipping', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner, 'HYBRID');
      const inventory = await stock(owner, f);
      await owner.query(SET_MODE, ['DROPSHIPPING', f.variant]);
      await actAsKeeper(owner, boss, f.location);
      await rejects(
        owner,
        CHECK,
        'dropshipping variant cannot hold stock',
        MOVE,
        [inventory, `op-${tag()}`, 'RECEIPT', 5, 0, boss.keeper],
      );
    }));

  it('accepts stock and movements for warehouse and hybrid variants', () =>
    inRollback(app, async () => {
      for (const mode of ['WAREHOUSE', 'HYBRID'] as const) {
        const f = await fixture(app, mode);
        const inventory = await stock(app, f);
        await actAsKeeper(app, boss, f.location);
        await app.query(MOVE, [
          inventory,
          `op-${tag()}`,
          'RECEIPT',
          5,
          0,
          boss.keeper,
        ]);
        const { rows } = await app.query<{ on_hand: number }>(
          'SELECT on_hand FROM app.inventory WHERE id = $1',
          [inventory],
        );
        expect(rows[0].on_hand).toBe(5);
      }
    }));

  it('refuses a mode change that would break a rule', () =>
    inRollback(owner, async () => {
      const hybrid = await fixture(owner, 'HYBRID');
      await offer(owner, hybrid, true);
      await rejects(
        owner,
        CHECK,
        'variant still has an active supplier offer',
        SET_MODE,
        ['WAREHOUSE', hybrid.variant],
      );
      const withStock = await fixture(owner, 'HYBRID');
      const inventory = await stock(owner, withStock);
      await actAsKeeper(owner, boss, withStock.location);
      await owner.query(MOVE, [
        inventory,
        `op-${tag()}`,
        'RECEIPT',
        3,
        0,
        boss.keeper,
      ]);
      await rejects(owner, CHECK, 'variant still holds stock', SET_MODE, [
        'DROPSHIPPING',
        withStock.variant,
      ]);
    }));

  it('allows a mode change once the rule holds', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner, 'HYBRID');
      const active = await offer(owner, f, true);
      await owner.query(
        'UPDATE app.supplier_offers SET active = false WHERE id = $1',
        [active],
      );
      await owner.query(SET_MODE, ['WAREHOUSE', f.variant]);
      await owner.query(SET_MODE, ['HYBRID', f.variant]);
      const g = await fixture(owner, 'HYBRID');
      await stock(owner, g);
      await owner.query(SET_MODE, ['DROPSHIPPING', g.variant]);
      await owner.query(SET_MODE, ['DROPSHIPPING', g.variant]);
    }));

  it('serializes a mode change against a concurrent receipt', async () => {
    const a = connect('store_migrator', 'pg_migrator_password');
    const b = connect('store_migrator', 'pg_migrator_password');
    await a.connect();
    await b.connect();
    const f = await fixture(owner, 'HYBRID');
    let inventory = '';
    try {
      inventory = await stock(owner, f);
      await a.query('BEGIN');
      await actAsKeeper(a, boss, f.location);
      await a.query(MOVE, [
        inventory,
        `op-${tag()}`,
        'RECEIPT',
        4,
        0,
        boss.keeper,
      ]);
      await b.query('BEGIN');
      const change = b.query(SET_MODE, ['DROPSHIPPING', f.variant]);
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
      const { rows } = await owner.query<{ fulfillment_mode: string }>(
        'SELECT fulfillment_mode FROM app.product_variants WHERE id = $1',
        [f.variant],
      );
      expect(rows[0].fulfillment_mode).toBe('HYBRID');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await a.end();
      await b.end();
      await owner.query(
        'DELETE FROM app.stock_movements WHERE inventory_id = $1',
        [inventory],
      );
      await owner.query(
        'DELETE FROM app.user_location_grants WHERE user_id = $1',
        [boss.keeper],
      );
      await owner.query('DELETE FROM app.inventory WHERE variant_id = $1', [
        f.variant,
      ]);
      await owner.query('DELETE FROM app.inventory_locations WHERE id = $1', [
        f.location,
      ]);
      await owner.query('DELETE FROM app.warehouses WHERE id = $1', [
        f.warehouse,
      ]);
      await owner.query('DELETE FROM app.suppliers WHERE id = $1', [
        f.supplier,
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

  it('serializes a mode change against a concurrent offer activation', async () => {
    const a = connect('store_migrator', 'pg_migrator_password');
    const b = connect('store_migrator', 'pg_migrator_password');
    await a.connect();
    await b.connect();
    const f = await fixture(owner, 'HYBRID');
    try {
      await a.query('BEGIN');
      await a.query(`${OFFER}`, [f.supplier, f.variant, `X-${tag()}`, true]);
      await b.query('BEGIN');
      const change = b.query(SET_MODE, ['WAREHOUSE', f.variant]);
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
        'DELETE FROM app.supplier_offers WHERE variant_id = $1',
        [f.variant],
      );
      await owner.query('DELETE FROM app.inventory_locations WHERE id = $1', [
        f.location,
      ]);
      await owner.query('DELETE FROM app.warehouses WHERE id = $1', [
        f.warehouse,
      ]);
      await owner.query('DELETE FROM app.suppliers WHERE id = $1', [
        f.supplier,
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
