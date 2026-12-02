import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
const UNIQUE = '23505';
const OBSERVE = `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, $2::app.availability_result, $3, $4::timestamptz, $5::timestamptz, $6, $7)`;
const COST = `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 700, 'KWD', $2::timestamptz, $3::timestamptz, $4)`;
const ELIGIBLE =
  'SELECT eligible, reason FROM app.offer_eligibility($1, $2::timestamptz)';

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
const at = (offsetMs: number): string =>
  new Date(Date.now() + offsetMs).toISOString();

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
  params: unknown[],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({
    code,
    message: expect.stringContaining(message) as unknown,
  });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

describe('supplier freshness rules (db)', () => {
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

  const fixture = async (
    client: pg.Client,
    mode = 'DROPSHIPPING',
    supplierStatus = 'ACTIVE',
    active = true,
  ) => {
    const t = tag();
    const author = await one(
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
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, now()) RETURNING id`,
      [product, `SKU-${t.toUpperCase()}`, mode],
    );
    const supplier = await one(
      client,
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', $2::app.operational_status, now()) RETURNING id`,
      [`SUP-${t}`, supplierStatus],
    );
    const offer = await one(
      client,
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, $4, now()) RETURNING id`,
      [supplier, variant, `X-${t}`, active],
    );
    return { author, variant, supplier, offer };
  };

  it('refuses observations that are late, future, expired, forged or out of order', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      const first = at(-60_000);
      const ok = [
        f.offer,
        'AVAILABLE',
        null,
        first,
        at(3_600_000),
        randomUUID(),
        f.author,
      ];
      await app.query(OBSERVE, ok);
      const next = (patch: Record<number, unknown>) =>
        Object.assign(
          [
            f.offer,
            'AVAILABLE',
            null,
            at(-30_000),
            at(3_600_000),
            randomUUID(),
            f.author,
          ],
          patch,
        );
      await rejects(
        app,
        CHECK,
        'author must be app.actor_id',
        OBSERVE,
        next({ 6: randomUUID() }),
      );
      await rejects(
        app,
        CHECK,
        'in the future',
        OBSERVE,
        next({ 3: at(60_000), 4: at(3_600_000) }),
      );
      await rejects(
        app,
        CHECK,
        'already expired',
        OBSERVE,
        next({ 4: at(-1000) }),
      );
      await rejects(app, CHECK, 'must be later', OBSERVE, next({ 3: first }));
      await rejects(
        app,
        CHECK,
        'must be later',
        OBSERVE,
        next({ 3: at(-120_000) }),
      );
      await rejects(
        app,
        CHECK,
        'quantity_check',
        OBSERVE,
        next({ 1: 'PARTIAL', 2: null }),
      );
      await rejects(
        app,
        CHECK,
        'quantity_check',
        OBSERVE,
        next({ 1: 'AVAILABLE', 2: 5 }),
      );
      await rejects(
        app,
        CHECK,
        'quantity_check',
        OBSERVE,
        next({ 1: 'PARTIAL', 2: 0 }),
      );
      await rejects(
        app,
        CHECK,
        'quantity_check',
        OBSERVE,
        next({ 1: 'PARTIAL', 2: -3 }),
      );
      await app.query(OBSERVE, next({ 1: 'PARTIAL', 2: 4 }));
    }));

  it('refuses a replayed operation key and any update', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      const key = randomUUID();
      await app.query(OBSERVE, [
        f.offer,
        'UNKNOWN',
        null,
        at(-60_000),
        at(3_600_000),
        key,
        f.author,
      ]);
      await rejects(app, UNIQUE, 'operation_key', OBSERVE, [
        f.offer,
        'UNKNOWN',
        null,
        at(-30_000),
        at(3_600_000),
        key,
        f.author,
      ]);
    }));

  it('keeps observations append-only for every role', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        at(-60_000),
        at(3_600_000),
        randomUUID(),
        f.author,
      ]);
      await rejects(
        owner,
        CHECK,
        'append-only',
        "UPDATE app.supplier_availability_observations SET status = 'UNAVAILABLE'",
        [],
      );
    }));

  it('lets the migrator load old observations', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await rejects(owner, CHECK, 'window_check', OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        at(-60_000),
        at(-61_000),
        randomUUID(),
        f.author,
      ]);
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        at(-600_000),
        at(-300_000),
        randomUUID(),
        f.author,
      ]);
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        at(-900_000),
        at(-800_000),
        randomUUID(),
        f.author,
      ]);
    }));

  it('checks the cost window', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      await owner.query(COST, [f.offer, at(-1000), at(3_600_000), f.author]);
      await owner.query(COST, [f.offer, at(-500), null, f.author]);
      await rejects(owner, CHECK, 'window_check', COST, [
        f.offer,
        at(-100),
        at(-200),
        f.author,
      ]);
    }));

  const ready = async (client: pg.Client, mode = 'DROPSHIPPING') => {
    const f = await fixture(client, mode);
    await client.query(OBSERVE, [
      f.offer,
      'AVAILABLE',
      null,
      at(-60_000),
      at(3_600_000),
      randomUUID(),
      f.author,
    ]);
    await client.query(COST, [f.offer, at(-60_000), at(3_600_000), f.author]);
    return f;
  };
  const verdict = async (offer: string, when = at(0)) =>
    (
      await owner.query<{ eligible: boolean; reason: string }>(ELIGIBLE, [
        offer,
        when,
      ])
    ).rows[0];

  it('says an offer is eligible only when everything is fresh', () =>
    inRollback(owner, async () => {
      for (const mode of ['DROPSHIPPING', 'HYBRID']) {
        const f = await ready(owner, mode);
        expect(await verdict(f.offer)).toEqual({
          eligible: true,
          reason: 'eligible',
        });
      }
    }));

  it('names the first reason an offer cannot be used', () =>
    inRollback(owner, async () => {
      expect(await verdict(randomUUID())).toEqual({
        eligible: false,
        reason: 'offer_missing',
      });
      const inactive = await fixture(owner, 'DROPSHIPPING', 'ACTIVE', false);
      expect((await verdict(inactive.offer)).reason).toBe('offer_inactive');
      const supplierOff = await fixture(
        owner,
        'DROPSHIPPING',
        'INACTIVE',
        true,
      );
      expect((await verdict(supplierOff.offer)).reason).toBe(
        'supplier_inactive',
      );
      const archived = await ready(owner);
      await owner.query(
        "UPDATE app.product_variants SET status = 'ARCHIVED' WHERE id = $1",
        [archived.variant],
      );
      expect((await verdict(archived.offer)).reason).toBe(
        'variant_not_sourced',
      );
      const none = await fixture(owner);
      expect((await verdict(none.offer)).reason).toBe('no_availability');
      await owner.query(OBSERVE, [
        none.offer,
        'UNAVAILABLE',
        null,
        at(-60_000),
        at(3_600_000),
        randomUUID(),
        none.author,
      ]);
      expect((await verdict(none.offer)).reason).toBe('unavailable');
      const unknown = await fixture(owner);
      await owner.query(OBSERVE, [
        unknown.offer,
        'UNKNOWN',
        null,
        at(-60_000),
        at(3_600_000),
        randomUUID(),
        unknown.author,
      ]);
      expect((await verdict(unknown.offer)).reason).toBe('unavailable');
      const noCost = await fixture(owner);
      await owner.query(OBSERVE, [
        noCost.offer,
        'PARTIAL',
        3,
        at(-60_000),
        at(3_600_000),
        randomUUID(),
        noCost.author,
      ]);
      expect((await verdict(noCost.offer)).reason).toBe('no_cost');
      await owner.query(COST, [noCost.offer, at(-60_000), null, noCost.author]);
      expect((await verdict(noCost.offer)).reason).toBe('cost_stale');
    }));

  it('treats data as stale from the moment its window ends', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const observed = new Date(Date.now() - 60_000);
      const until = new Date(Date.now() + 120_000);
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        observed.toISOString(),
        until.toISOString(),
        randomUUID(),
        f.author,
      ]);
      await owner.query(COST, [
        f.offer,
        observed.toISOString(),
        until.toISOString(),
        f.author,
      ]);
      expect(
        (await verdict(f.offer, new Date(until.getTime() - 1).toISOString()))
          .reason,
      ).toBe('eligible');
      expect((await verdict(f.offer, until.toISOString())).reason).toBe(
        'availability_stale',
      );
      expect(
        (await verdict(f.offer, new Date(until.getTime() + 1000).toISOString()))
          .reason,
      ).toBe('availability_stale');
      expect(
        (await verdict(f.offer, new Date(observed.getTime() - 1).toISOString()))
          .reason,
      ).toBe('no_availability');
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        new Date(until.getTime() + 1000).toISOString(),
        new Date(until.getTime() + 60_000).toISOString(),
        randomUUID(),
        f.author,
      ]);
      expect(
        (await verdict(f.offer, new Date(until.getTime() + 2000).toISOString()))
          .reason,
      ).toBe('cost_stale');
    }));

  it('orders observations per offer, not across offers', () =>
    inRollback(app, async () => {
      const f = await fixture(app);
      const g = await fixture(app);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        f.author,
      ]);
      await app.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        at(-30_000),
        at(3_600_000),
        randomUUID(),
        f.author,
      ]);
      await app.query(OBSERVE, [
        g.offer,
        'AVAILABLE',
        null,
        at(-90_000),
        at(3_600_000),
        randomUUID(),
        f.author,
      ]);
    }));

  it('applies the cost window edges and ignores a cost that starts later', () =>
    inRollback(owner, async () => {
      const f = await fixture(owner);
      const start = new Date(Date.now() - 120_000);
      const end = new Date(Date.now() + 120_000);
      const long = new Date(Date.now() + 3_600_000);
      await owner.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        start.toISOString(),
        long.toISOString(),
        randomUUID(),
        f.author,
      ]);
      await owner.query(COST, [
        f.offer,
        start.toISOString(),
        end.toISOString(),
        f.author,
      ]);
      expect(
        (await verdict(f.offer, new Date(end.getTime() - 1).toISOString()))
          .reason,
      ).toBe('eligible');
      expect((await verdict(f.offer, end.toISOString())).reason).toBe(
        'cost_stale',
      );
      const later = await fixture(owner);
      await owner.query(OBSERVE, [
        later.offer,
        'AVAILABLE',
        null,
        start.toISOString(),
        long.toISOString(),
        randomUUID(),
        later.author,
      ]);
      await owner.query(COST, [
        later.offer,
        new Date(Date.now() + 1_800_000).toISOString(),
        long.toISOString(),
        later.author,
      ]);
      expect((await verdict(later.offer)).reason).toBe('no_cost');
      expect(
        (
          await verdict(
            later.offer,
            new Date(Date.now() + 2_400_000).toISOString(),
          )
        ).reason,
      ).toBe('eligible');
    }));

  it('makes a second writer wait and then refuse an equal timestamp', async () => {
    const a = connect('store_app', 'pg_app_password');
    const b = connect('store_app', 'pg_app_password');
    await a.connect();
    await b.connect();
    const f = await fixture(owner);
    try {
      const stamp = at(-60_000);
      await a.query('BEGIN');
      await a.query(`SELECT set_config('app.actor_id', $1, true)`, [f.author]);
      await a.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        stamp,
        at(3_600_000),
        randomUUID(),
        f.author,
      ]);
      await b.query('BEGIN');
      await b.query(`SELECT set_config('app.actor_id', $1, true)`, [f.author]);
      const second = b.query(OBSERVE, [
        f.offer,
        'AVAILABLE',
        null,
        stamp,
        at(3_600_000),
        randomUUID(),
        f.author,
      ]);
      const early = await Promise.race([
        second.then(
          () => 'done' as const,
          () => 'done' as const,
        ),
        new Promise<'waiting'>((resolve) =>
          setTimeout(() => resolve('waiting'), 400),
        ),
      ]);
      expect(early).toBe('waiting');
      await a.query('COMMIT');
      await expect(second).rejects.toMatchObject({ code: CHECK });
      await b.query('ROLLBACK');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await a.end();
      await b.end();
      await owner.query(
        'DELETE FROM app.supplier_availability_observations WHERE offer_id = $1',
        [f.offer],
      );
      await owner.query('DELETE FROM app.supplier_offers WHERE id = $1', [
        f.offer,
      ]);
      await owner.query('DELETE FROM app.suppliers WHERE id = $1', [
        f.supplier,
      ]);
      await owner.query('DELETE FROM app.product_variants WHERE id = $1', [
        f.variant,
      ]);
    }
  });
});
