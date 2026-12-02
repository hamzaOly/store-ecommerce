import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService, tokenHash } from '../../src/auth/session.service.js';
import { configureApp } from '../../src/configure-app.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const STAFF = '__Host-store_staff';
const UUID = '00000000-0000-4000-8000-000000000000';

type Version = {
  id: string;
  amountFils: number;
  currency: string;
  current: boolean;
  createdBy: string;
};
type Json = {
  items: Version[];
  version: Version;
  previousFils: number | null;
};

describe('staff price and cost management (db)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;
  let sessions: SessionService;
  const t = randomBytes(3).toString('hex');
  const cookie: Record<string, string> = {};
  const id: Record<string, string> = {};
  const staff: string[] = [];
  const roles: string[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let admin = '';
  let category = '';
  let product = '';
  let supplier = '';
  let variant = '';
  const variants: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async () => {
    const made = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    staff.push(made);
    return made;
  };
  const withRole = async (family: string) => {
    const made = await user();
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [
        `${family.slice(0, 3).toLowerCase()}_${t}_${randomBytes(2).toString('hex')}`,
        family,
      ],
    );
    roles.push(role);
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [made, role, admin],
    );
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [made, randomBytes(40)],
    );
    return made;
  };
  const session = async (who: string) => {
    const issued = await sessions.create({
      userId: id[who],
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    cookie[who] = `${STAFF}=${issued.token}`;
  };
  const get = (path: string, who?: string) => {
    const req = request(app.getHttpServer()).get(`/staff/variants${path}`);
    if (who !== undefined) {
      req.set('Cookie', cookie[who]);
    }
    return req;
  };
  const post = (path: string, who: string, body: unknown = {}) =>
    request(app.getHttpServer())
      .post(`/staff/variants${path}`)
      .set('Cookie', cookie[who])
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(body as object);
  const newVariant = async (mode = 'DROPSHIPPING') => {
    const made = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, now()) RETURNING id`,
      [
        product,
        `PRC-${t.toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`,
        mode,
      ],
    );
    variants.push(made);
    return made;
  };
  const audit = async (entity: string) =>
    (
      await db.query<{
        action: string;
        details: { amountFils: number; previousFils: number | null };
      }>(
        'SELECT action, details FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entity],
      )
    ).rows;

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    db = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_migrator',
      password: readFileSync(
        '/run/secrets/pg_migrator_password',
        'utf8',
      ).trim(),
    });
    await db.connect();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
    admin = await user();
    id.owner = await withRole('STORE_OWNER');
    id.finance = await withRole('FINANCE');
    id.keeper = await withRole('WAREHOUSE_OPERATIONS');
    id.sales = await withRole('SALES');
    for (const who of ['owner', 'finance', 'keeper', 'sales']) {
      await session(who);
    }
    category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`prc-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `prc-${t}`],
    );
    supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`SUP-${t}`],
    );
    variant = await newVariant();
    await db.query(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, true, now())`,
      [supplier, variant, `X-${t}`],
    );
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    await db.query('DELETE FROM app.supplier_offers WHERE supplier_id = $1', [
      supplier,
    ]);
    await db.query('DELETE FROM app.suppliers WHERE id = $1', [supplier]);
    await db.query(
      'DELETE FROM app.variant_prices WHERE variant_id = ANY($1)',
      [variants],
    );
    await db.query('DELETE FROM app.product_costs WHERE variant_id = ANY($1)', [
      variants,
    ]);
    await db.query('DELETE FROM app.product_variants WHERE id = ANY($1)', [
      variants,
    ]);
    await db.query('DELETE FROM app.products WHERE id = $1', [product]);
    await db.query('DELETE FROM app.categories WHERE id = $1', [category]);
    await db.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [staff],
    );
    await db.query('DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [
      staff,
    ]);
    await db.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      staff,
    ]);
    await db.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [staff],
    );
    await db.query('DELETE FROM app.user_roles WHERE user_id = ANY($1)', [
      staff,
    ]);
    await db.query('DELETE FROM app.roles WHERE id = ANY($1)', [roles]);
    await db.query('DELETE FROM app.users WHERE id = ANY($1)', [staff]);
    await db.end();
    await app.close();
  });

  it('refuses missing sessions and roles that lack the authority', async () => {
    const routes: ['get' | 'post', string][] = [
      ['get', `/${UUID}/prices`],
      ['post', `/${UUID}/prices`],
      ['get', `/${UUID}/costs`],
      ['post', `/${UUID}/costs`],
    ];
    for (const [method, path] of routes) {
      const bare =
        method === 'get'
          ? await get(path)
          : await request(app.getHttpServer())
              .post(`/staff/variants${path}`)
              .set('Origin', ORIGIN)
              .set('Content-Type', 'application/json')
              .send({});
      expect(bare.status).toBe(401);
    }
    for (const who of ['finance', 'keeper', 'sales']) {
      expect((await get(`/${UUID}/prices`, who)).status).toBe(403);
      expect((await post(`/${UUID}/prices`, who)).status).toBe(403);
      expect((await post(`/${UUID}/costs`, who)).status).toBe(403);
    }
    expect((await get(`/${UUID}/costs`, 'keeper')).status).toBe(403);
    expect((await get(`/${UUID}/costs`, 'sales')).status).toBe(403);
    await get(`/${UUID}/costs`, 'finance').expect(404);
    await get(`/${UUID}/costs`, 'owner').expect(404);
    await get(`/${UUID}/prices`, 'owner').expect(404);
    await post(`/${UUID}/prices`, 'owner', { amountFils: 1000 }).expect(404);
    await post('/not-a-uuid/prices', 'owner', { amountFils: 1000 }).expect(404);
  });

  it('sets prices as new versions and the public catalog follows', async () => {
    const empty = (await get(`/${variant}/prices`, 'owner').expect(200))
      .body as Json;
    expect(empty.items).toEqual([]);
    const first = (
      await post(`/${variant}/prices`, 'owner', { amountFils: 2500 }).expect(
        201,
      )
    ).body as Json;
    expect(first.version).toMatchObject({
      amountFils: 2500,
      currency: 'KWD',
      current: true,
      createdBy: id.owner,
    });
    expect(first.previousFils).toBeNull();
    const shown = await request(app.getHttpServer()).get(
      `/catalog/products/prc-${t}`,
    );
    expect(shown.status).toBe(200);
    expect(JSON.stringify(shown.body)).toContain('2500');
    const second = (
      await post(`/${variant}/prices`, 'owner', { amountFils: 3000 }).expect(
        201,
      )
    ).body as Json;
    expect(second.previousFils).toBe(2500);
    const history = (await get(`/${variant}/prices`, 'owner').expect(200))
      .body as Json;
    expect(history.items.map((i) => [i.amountFils, i.current])).toEqual([
      [3000, true],
      [2500, false],
    ]);
    const after = await request(app.getHttpServer()).get(
      `/catalog/products/prc-${t}`,
    );
    expect(JSON.stringify(after.body)).toContain('3000');
    expect(JSON.stringify(after.body)).not.toContain('2500');
    const same = await post(`/${variant}/prices`, 'owner', {
      amountFils: 3000,
    }).expect(409);
    expect(same.body).toEqual({ error: 'conflict', reason: 'unchanged' });
    expect(
      (await audit(variant)).map((a) => [
        a.action,
        a.details.amountFils,
        a.details.previousFils,
      ]),
    ).toEqual([
      ['price.set', 2500, null],
      ['price.set', 3000, 2500],
    ]);
  });

  it('keeps costs out of the public API and records them as versions', async () => {
    const made = (
      await post(`/${variant}/costs`, 'owner', { costFils: 1200 }).expect(201)
    ).body as Json;
    expect(made.version).toMatchObject({ amountFils: 1200, current: true });
    await post(`/${variant}/costs`, 'owner', { costFils: 1300 }).expect(201);
    await post(`/${variant}/costs`, 'owner', { costFils: 1300 }).expect(409);
    const seen = (await get(`/${variant}/costs`, 'finance').expect(200))
      .body as Json;
    expect(seen.items.map((i) => i.amountFils)).toEqual([1300, 1200]);
    const publicDetail = await request(app.getHttpServer()).get(
      `/catalog/products/prc-${t}`,
    );
    const publicList = await request(app.getHttpServer()).get(
      `/catalog/products?q=prc-${t}`,
    );
    for (const res of [publicDetail, publicList]) {
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('1300');
      expect(text).not.toContain('1200');
      expect(text.toLowerCase()).not.toContain('cost');
    }
    expect(
      (await audit(variant)).filter((a) => a.action === 'cost.set'),
    ).toHaveLength(2);
  });

  it('refuses bad amounts and unknown fields', async () => {
    const bad: unknown[] = [
      {},
      { amountFils: 0 },
      { amountFils: -5 },
      { amountFils: 1.5 },
      { amountFils: '100' },
      { amountFils: null },
      { amountFils: 1_000_000_001 },
      { amountFils: Number.NaN },
      { amountFils: 100, currency: 'USD' },
      { amountFils: 100, validFrom: '2020-01-01T00:00:00.000Z' },
      { costFils: 100 },
      [],
    ];
    for (const body of bad) {
      const res = await post(`/${variant}/prices`, 'owner', body);
      expect({ body, status: res.status }).toEqual({ body, status: 400 });
    }
    await post(`/${variant}/costs`, 'owner', { amountFils: 100 }).expect(400);
    await post(`/${variant}/prices`, 'owner', {
      amountFils: 1_000_000_000,
    }).expect(201);
    await post(`/${variant}/prices`, 'owner', { amountFils: 1 }).expect(201);
  });

  it('requires a fresh second factor for prices and cost changes', async () => {
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, mfa_at, last_seen_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() - interval '1 day', now() + interval '1 hour', now() - interval '1 day', now())`,
      [id.owner, tokenHash(token)],
    );
    cookie.owner = `${STAFF}=${token}`;
    for (const res of [
      await get(`/${variant}/prices`, 'owner'),
      await post(`/${variant}/prices`, 'owner', { amountFils: 4000 }),
      await post(`/${variant}/costs`, 'owner', { costFils: 1400 }),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'step_up_required' });
    }
    await get(`/${variant}/costs`, 'owner').expect(200);
    await session('owner');
    await post(`/${variant}/prices`, 'owner', { amountFils: 4000 }).expect(201);
  });

  it('refuses a version older than one already scheduled', async () => {
    const v = await newVariant();
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 5000, 'KWD', now() + interval '1 day', $2)`,
      [v, admin],
    );
    const res = await post(`/${v}/prices`, 'owner', {
      amountFils: 4000,
    }).expect(409);
    expect(res.body).toEqual({ error: 'conflict', reason: 'version_conflict' });
  });

  it('keeps the history ordered under concurrent changes', async () => {
    const v = await newVariant();
    const amounts = [1100, 1200, 1300, 1400, 1500, 1600];
    const results = await Promise.all(
      amounts.map((amountFils) =>
        post(`/${v}/prices`, 'owner', { amountFils }),
      ),
    );
    const made = results.filter((r) => r.status === 201).length;
    expect(made).toBeGreaterThanOrEqual(1);
    expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(
      true,
    );
    const { rows } = await db.query<{ valid_from: Date; amount_fils: string }>(
      'SELECT valid_from, amount_fils::text FROM app.variant_prices WHERE variant_id = $1 ORDER BY valid_from',
      [v],
    );
    expect(rows).toHaveLength(made);
    const times = rows.map((r) => r.valid_from.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
    const history = (await get(`/${v}/prices`, 'owner').expect(200))
      .body as Json;
    expect(history.items.filter((i) => i.current)).toHaveLength(1);
    expect(history.items[0].current).toBe(true);
  });
});
