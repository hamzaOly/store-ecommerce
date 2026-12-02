import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
const PRICE = `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 1000, 'KWD', $2::timestamptz, $3)`;
const COST = `INSERT INTO app.product_costs (variant_id, cost_fils, currency, valid_from, created_by) VALUES ($1, 700, 'KWD', $2::timestamptz, $3)`;
const OFFER_COST = `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, created_by) VALUES ($1, 700, 'KWD', $2::timestamptz, $3)`;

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
  params: unknown[],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({
    code: CHECK,
    message: expect.stringContaining(message) as unknown,
  });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

describe('price and cost rules (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await owner.connect();
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
    await owner.end();
  });

  const fixture = async (client: pg.Client) => {
    const t = tag();
    const author = await one(
      client,
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const other = await one(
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
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'HYBRID', now()) RETURNING id`,
      [product, `SKU-${t.toUpperCase()}`],
    );
    const supplier = await one(
      client,
      `INSERT INTO app.suppliers (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`SUP-${t}`],
    );
    const offer = await one(
      client,
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, false, now()) RETURNING id`,
      [supplier, variant, `X-${t}`],
    );
    return { author, other, variant, offer };
  };

  const CASES: [string, string, 'variant' | 'offer'][] = [
    ['price', PRICE, 'variant'],
    ['cost', COST, 'variant'],
    ['offer cost', OFFER_COST, 'offer'],
  ];

  it('refuses a version whose author is not the acting user', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      for (const [, sql, key] of CASES) {
        const target = key === 'variant' ? f.variant : f.offer;
        await rejects(app, 'author must be app.actor_id', sql, [
          target,
          new Date().toISOString(),
          f.other,
        ]);
        await app.query(sql, [target, new Date().toISOString(), f.author]);
      }
    }));

  it('refuses a version that is not later than the latest', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      const base = Date.now();
      for (const [, sql, key] of CASES) {
        const target = key === 'variant' ? f.variant : f.offer;
        await app.query(sql, [target, new Date(base).toISOString(), f.author]);
        for (const at of [base, base - 1000]) {
          await rejects(app, 'version must be later', sql, [
            target,
            new Date(at).toISOString(),
            f.author,
          ]);
        }
        await app.query(sql, [
          target,
          new Date(base + 1000).toISOString(),
          f.author,
        ]);
      }
    }));

  it('orders versions per variant and per offer, not across them', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      const g = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      const base = Date.now();
      for (const [, sql, key] of CASES) {
        const first = key === 'variant' ? f.variant : f.offer;
        const second = key === 'variant' ? g.variant : g.offer;
        await app.query(sql, [first, new Date(base).toISOString(), f.author]);
        await app.query(sql, [
          second,
          new Date(base - 5000).toISOString(),
          f.author,
        ]);
      }
    }));

  it('lets the migrator load history out of order', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const base = Date.now();
      for (const [, sql, key] of CASES) {
        const target = key === 'variant' ? f.variant : f.offer;
        await owner.query(sql, [
          target,
          new Date(base).toISOString(),
          f.author,
        ]);
        await owner.query(sql, [
          target,
          new Date(base - 5000).toISOString(),
          f.other,
        ]);
      }
    }));

  it('seeds costs:edit for the store owner family only', async () => {
    const { rows } = await owner.query<{ family: string }>(
      `SELECT fp.family::text AS family FROM app.role_family_permissions fp
         JOIN app.permissions p ON p.id = fp.permission_id WHERE p.code = 'costs:edit'`,
    );
    expect(rows.map((r) => r.family)).toEqual(['STORE_OWNER']);
  });
});
