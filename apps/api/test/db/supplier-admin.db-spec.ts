import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService } from '../../src/auth/session.service.js';
import { configureApp } from '../../src/configure-app.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const STAFF = '__Host-store_staff';
const UUID = '00000000-0000-4000-8000-000000000000';

type Json = {
  id: string;
  updatedAt: string;
  status: string;
  active: boolean;
  items: { id: string; costFils?: number; status?: string }[];
  total: number;
  eligibility: { eligible: boolean; reason: string };
  observation: { id: string; status: string; quantity: number | null };
  replayed: boolean;
  costFils: number;
};

describe('staff supplier management (db)', () => {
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
  const variants: string[] = [];
  const suppliers: string[] = [];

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
    const issued = await sessions.create({
      userId: made,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return { made, cookie: `${STAFF}=${issued.token}` };
  };
  const call = (
    method: 'get' | 'post' | 'patch',
    path: string,
    who?: string,
    body?: unknown,
  ) => {
    const req = request(app.getHttpServer())[method](`/staff${path}`);
    if (who !== undefined) {
      req.set('Cookie', cookie[who]);
    }
    if (method !== 'get') {
      req
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send((body ?? {}) as object);
    }
    return req;
  };
  const newVariant = async (mode = 'HYBRID') => {
    const made = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, now()) RETURNING id`,
      [
        product,
        `SUP-${t.toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`,
        mode,
      ],
    );
    variants.push(made);
    return made;
  };
  const supplier = async (label: string) => {
    const res = await call('post', '/suppliers', 'owner', {
      code: `SUP-${t.toUpperCase()}-${label.toUpperCase()}`,
      nameAr: 'ar',
      nameEn: label,
    }).expect(201);
    suppliers.push((res.body as Json).id);
    return res.body as Json;
  };
  const offer = async (supplierId: string, variantId: string, label: string) =>
    (
      await call('post', `/suppliers/${supplierId}/offers`, 'owner', {
        variantId,
        externalSku: `X-${t}-${label}`,
        leadTimeDays: 3,
      }).expect(201)
    ).body as Json;
  const when = (ms: number) => new Date(Date.now() + ms).toISOString();
  const observe = (offerId: string, extra: object = {}, who = 'owner') =>
    call('post', `/offers/${offerId}/availability`, who, {
      status: 'AVAILABLE',
      observedAt: when(-60_000),
      validUntil: when(3_600_000),
      operationKey: randomUUID(),
      ...extra,
    });
  const audit = async (entity: string) =>
    (
      await db.query<{ action: string }>(
        'SELECT action FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entity],
      )
    ).rows.map((r) => r.action);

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
    for (const [who, family] of [
      ['owner', 'STORE_OWNER'],
      ['finance', 'FINANCE'],
      ['keeper', 'WAREHOUSE_OPERATIONS'],
      ['sales', 'SALES'],
    ] as const) {
      const made = await withRole(family);
      id[who] = made.made;
      cookie[who] = made.cookie;
    }
    category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`sup-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `sup-${t}`],
    );
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    const offers = `(SELECT id FROM app.supplier_offers WHERE supplier_id = ANY($1))`;
    await db.query(
      `DELETE FROM app.supplier_availability_observations WHERE offer_id IN ${offers}`,
      [suppliers],
    );
    await db.query(
      `DELETE FROM app.supplier_offer_costs WHERE offer_id IN ${offers}`,
      [suppliers],
    );
    await db.query(
      'DELETE FROM app.supplier_offers WHERE supplier_id = ANY($1)',
      [suppliers],
    );
    await db.query('DELETE FROM app.suppliers WHERE id = ANY($1)', [suppliers]);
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

  const CONFIG: ['get' | 'post' | 'patch', string][] = [
    ['get', '/suppliers'],
    ['post', '/suppliers'],
    ['patch', `/suppliers/${UUID}`],
    ['post', `/suppliers/${UUID}/offers`],
    ['get', '/offers'],
    ['get', `/offers/${UUID}`],
    ['patch', `/offers/${UUID}`],
  ];
  const CATALOG: ['get' | 'post', string][] = [
    ['get', `/offers/${UUID}/availability`],
    ['post', `/offers/${UUID}/availability`],
  ];

  it('refuses sessions and roles without the right authority', async () => {
    for (const [method, path] of [
      ...CONFIG,
      ...CATALOG,
      ['get', `/offers/${UUID}/costs`],
      ['post', `/offers/${UUID}/costs`],
    ] as ['get' | 'post' | 'patch', string][]) {
      const bare = request(app.getHttpServer())[method](`/staff${path}`);
      if (method !== 'get') {
        bare
          .set('Origin', ORIGIN)
          .set('Content-Type', 'application/json')
          .send({});
      }
      expect((await bare).status).toBe(401);
    }
    for (const who of ['finance', 'keeper', 'sales']) {
      for (const [method, path] of [...CONFIG, ...CATALOG]) {
        const res = await call(method as 'get', path, who);
        expect({ path, who, status: res.status }).toEqual({
          path,
          who,
          status: 403,
        });
      }
      expect((await call('post', `/offers/${UUID}/costs`, who)).status).toBe(
        403,
      );
    }
    expect((await call('get', `/offers/${UUID}/costs`, 'keeper')).status).toBe(
      403,
    );
    await call('get', `/offers/${UUID}/costs`, 'finance').expect(404);
  });

  it('manages suppliers and audits the writes', async () => {
    const made = await supplier('main');
    expect(made.status).toBe('INACTIVE');
    const dup = await call('post', '/suppliers', 'owner', {
      code: `SUP-${t.toUpperCase()}-MAIN`,
      nameAr: 'a',
      nameEn: 'b',
    }).expect(409);
    expect(dup.body).toEqual({ error: 'conflict', reason: 'code_taken' });
    const bad: unknown[] = [
      {},
      { code: 'lower', nameAr: 'a', nameEn: 'b' },
      { code: 'A', nameAr: 'a', nameEn: 'b' },
      { code: 'SUP-X1', nameAr: '', nameEn: 'b' },
      { code: 'SUP-X1', nameAr: 'a', nameEn: 'b', status: 'ACTIVE' },
      { code: 'SUP-X1', nameAr: 'a', nameEn: 'b', contactPhone: '123' },
      { code: 'SUP-X1', nameAr: 'a', nameEn: 'b', contactEmail: 'x' },
    ];
    for (const body of bad) {
      expect((await call('post', '/suppliers', 'owner', body)).status).toBe(
        400,
      );
    }
    const patched = (
      await call('patch', `/suppliers/${made.id}`, 'owner', {
        expectedUpdatedAt: made.updatedAt,
        status: 'ACTIVE',
        contactPhone: '+962790000000',
      }).expect(200)
    ).body as Json;
    expect(patched.status).toBe('ACTIVE');
    await call('patch', `/suppliers/${made.id}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      nameEn: 'late',
    }).expect(409);
    await call('patch', `/suppliers/${made.id}`, 'owner', {
      expectedUpdatedAt: patched.updatedAt,
    }).expect(400);
    await call('patch', `/suppliers/${UUID}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      nameEn: 'x',
    }).expect(404);
    expect(await audit(made.id)).toEqual(['create', 'update']);
    const listed = (await call('get', '/suppliers', 'owner').expect(200))
      .body as Json;
    expect(listed.items.map((s) => s.id)).toContain(made.id);
  });

  it('manages offers and enforces the source mode', async () => {
    const s = await supplier('offers');
    const v = await newVariant('HYBRID');
    const made = await offer(s.id, v, 'a');
    expect(made.active).toBe(false);
    const dupVariant = await call(
      'post',
      `/suppliers/${s.id}/offers`,
      'owner',
      { variantId: v, externalSku: `X-${t}-b`, leadTimeDays: 1 },
    ).expect(409);
    expect(dupVariant.body.reason).toBe('duplicate');
    const dupSku = await call('post', `/suppliers/${s.id}/offers`, 'owner', {
      variantId: await newVariant(),
      externalSku: `X-${t}-a`,
      leadTimeDays: 1,
    }).expect(409);
    expect(dupSku.body.reason).toBe('duplicate');
    await call('post', `/suppliers/${UUID}/offers`, 'owner', {
      variantId: v,
      externalSku: 'ABC',
      leadTimeDays: 1,
    }).expect(404);
    expect(
      (
        await call('post', `/suppliers/${s.id}/offers`, 'owner', {
          variantId: UUID,
          externalSku: 'ABC',
          leadTimeDays: 1,
        }).expect(409)
      ).body.reason,
    ).toBe('reference_missing');
    const base = { variantId: v, externalSku: 'ABC-1', leadTimeDays: 1 };
    for (const extra of [
      { leadTimeDays: 366 },
      { leadTimeDays: -1 },
      { leadTimeDays: 1.5 },
      { minQuantity: 0 },
      { minQuantity: 5, maxQuantity: 2 },
      { externalSku: '-bad' },
      { externalSku: '' },
      { active: true },
      { variantId: 'x' },
    ]) {
      expect(
        (
          await call('post', `/suppliers/${s.id}/offers`, 'owner', {
            ...base,
            ...extra,
          })
        ).status,
      ).toBe(400);
    }
    const on = (
      await call('patch', `/offers/${made.id}`, 'owner', {
        expectedUpdatedAt: made.updatedAt,
        active: true,
        minQuantity: 2,
        maxQuantity: 9,
      }).expect(200)
    ).body as Json;
    expect(on.active).toBe(true);
    await call('patch', `/offers/${made.id}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      leadTimeDays: 1,
    }).expect(409);
    await call('patch', `/offers/${made.id}`, 'owner', {
      expectedUpdatedAt: on.updatedAt,
      minQuantity: 10,
      maxQuantity: 5,
    }).expect(400);
    await call('patch', `/offers/${made.id}`, 'owner', {
      expectedUpdatedAt: on.updatedAt,
    }).expect(400);
    await call('patch', `/offers/${UUID}`, 'owner', {
      expectedUpdatedAt: on.updatedAt,
      leadTimeDays: 2,
    }).expect(404);
    const wh = await newVariant('WAREHOUSE');
    const whOffer = await offer(s.id, wh, 'wh');
    const blocked = await call('patch', `/offers/${whOffer.id}`, 'owner', {
      expectedUpdatedAt: whOffer.updatedAt,
      active: true,
    }).expect(409);
    expect(blocked.body).toEqual({
      error: 'conflict',
      reason: 'mode_conflict',
    });
    const byVariant = (
      await call('get', `/offers?variantId=${v}`, 'owner').expect(200)
    ).body as Json;
    expect(byVariant.items.map((o) => o.id)).toEqual([made.id]);
    expect(byVariant.total).toBe(1);
    for (const q of [
      'limit=0',
      'limit=101',
      'variantId=x',
      'other=1',
      'offset=-1',
    ]) {
      await call('get', `/offers?${q}`, 'owner').expect(400);
    }
    expect(await audit(made.id)).toEqual(['create', 'update']);
  });

  it('records availability once per key and in order', async () => {
    const s = await supplier('avail');
    const o = await offer(s.id, await newVariant(), 'v');
    const key = randomUUID();
    const first = (await observe(o.id, { operationKey: key }).expect(201))
      .body as Json;
    expect(first.replayed).toBe(false);
    const payload = {
      status: 'AVAILABLE',
      observedAt: when(-60_000),
      validUntil: when(3_600_000),
      operationKey: key,
    };
    const stored = (
      await db.query<{ observed_at: Date; valid_until: Date }>(
        'SELECT observed_at, valid_until FROM app.supplier_availability_observations WHERE operation_key = $1',
        [key],
      )
    ).rows[0];
    const same = {
      ...payload,
      observedAt: stored.observed_at.toISOString(),
      validUntil: stored.valid_until.toISOString(),
    };
    const again = (
      await call('post', `/offers/${o.id}/availability`, 'owner', same).expect(
        200,
      )
    ).body as Json;
    expect(again.replayed).toBe(true);
    expect(again.observation.id).toBe(first.observation.id);
    const second = await withRole('STORE_OWNER');
    cookie.owner2 = second.cookie;
    expect(
      (
        await call(
          'post',
          `/offers/${o.id}/availability`,
          'owner2',
          same,
        ).expect(409)
      ).body.reason,
    ).toBe('operation_key_conflict');
    expect(
      (
        await call('post', `/offers/${o.id}/availability`, 'owner', {
          ...same,
          validUntil: when(7_200_000),
        }).expect(409)
      ).body.reason,
    ).toBe('operation_key_conflict');
    expect(
      (
        await call('post', `/offers/${o.id}/availability`, 'owner', {
          ...same,
          status: 'UNAVAILABLE',
        }).expect(409)
      ).body.reason,
    ).toBe('operation_key_conflict');
    expect(
      (await observe(o.id, { observedAt: when(-120_000) }).expect(409)).body
        .reason,
    ).toBe('observation_out_of_order');
    expect(
      (
        await observe(o.id, {
          observedAt: stored.observed_at.toISOString(),
        }).expect(409)
      ).body.reason,
    ).toBe('observation_out_of_order');
    expect(
      (
        await observe(o.id, {
          observedAt: when(60_000),
          validUntil: when(3_600_000),
        }).expect(409)
      ).body.reason,
    ).toBe('observation_future');
    expect(
      (
        await observe(o.id, {
          observedAt: when(-30_000),
          validUntil: when(-1000),
        }).expect(409)
      ).body.reason,
    ).toBe('observation_expired');
    const partial = (
      await observe(o.id, {
        status: 'PARTIAL',
        quantity: 4,
        observedAt: when(-30_000),
      }).expect(201)
    ).body as Json;
    expect(partial.observation).toMatchObject({
      status: 'PARTIAL',
      quantity: 4,
    });
    const bad: object[] = [
      { status: 'PARTIAL' },
      { status: 'AVAILABLE', quantity: 3 },
      { status: 'PARTIAL', quantity: 0 },
      { status: 'NOPE' },
      { observedAt: '2026-01-01' },
      { validUntil: when(-3_600_000), observedAt: when(-1000) },
      { operationKey: 'short' },
      { extra: 1 },
      { sourceNote: 'n'.repeat(501) },
    ];
    for (const extra of bad) {
      const res = await observe(o.id, extra);
      expect({ extra, status: res.status }).toEqual({ extra, status: 400 });
    }
    await observe(UUID).expect(404);
    const history = (
      await call('get', `/offers/${o.id}/availability`, 'owner').expect(200)
    ).body as Json;
    expect(history.items).toHaveLength(2);
    expect(await audit(o.id)).toEqual([
      'create',
      'availability.observe',
      'availability.observe',
    ]);
  });

  it('keeps one winner per timestamp under concurrent observations', async () => {
    const s = await supplier('race');
    const o = await offer(s.id, await newVariant(), 'r');
    const at = when(-60_000);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => observe(o.id, { observedAt: at })),
    );
    expect(
      results.map((r) => r.status).every((c) => c === 201 || c === 409),
    ).toBe(true);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(
      results
        .filter((r) => r.status === 409)
        .every((r) => r.body.reason === 'observation_out_of_order'),
    ).toBe(true);
    const { rows } = await db.query(
      'SELECT 1 FROM app.supplier_availability_observations WHERE offer_id = $1',
      [o.id],
    );
    expect(rows).toHaveLength(1);
  });

  it('records offer costs with a window and hides them from the offer view', async () => {
    const s = await supplier('cost');
    const o = await offer(s.id, await newVariant(), 'c');
    const made = (
      await call('post', `/offers/${o.id}/costs`, 'owner', {
        costFils: 700,
        validUntil: when(3_600_000),
      }).expect(201)
    ).body as Json;
    expect(made.costFils).toBe(700);
    await call('post', `/offers/${o.id}/costs`, 'owner', {
      costFils: 800,
      validUntil: when(-1000),
    }).expect(409);
    for (const body of [
      {},
      { costFils: 0, validUntil: when(1000) },
      { costFils: 5 },
      { costFils: 5, validUntil: 'x' },
      { costFils: 5, validUntil: when(1000), currency: 'USD' },
    ]) {
      expect(
        (await call('post', `/offers/${o.id}/costs`, 'owner', body)).status,
      ).toBe(400);
    }
    await call('post', `/offers/${UUID}/costs`, 'owner', {
      costFils: 5,
      validUntil: when(1000),
    }).expect(404);
    const seen = (
      await call('get', `/offers/${o.id}/costs`, 'finance').expect(200)
    ).body as Json;
    expect(seen.items.map((c) => c.costFils)).toEqual([700]);
    const view = await call('get', `/offers/${o.id}`, 'owner').expect(200);
    expect(JSON.stringify(view.body).toLowerCase()).not.toContain('cost');
    expect(JSON.stringify(view.body)).not.toContain('700');
  });

  it('reports eligibility step by step', async () => {
    const s = await supplier('elig');
    const o = await offer(s.id, await newVariant(), 'e');
    const reason = async (query = '') =>
      (
        (await call('get', `/offers/${o.id}${query}`, 'owner').expect(200))
          .body as Json
      ).eligibility.reason;
    expect(await reason()).toBe('offer_inactive');
    const on = (
      await call('patch', `/offers/${o.id}`, 'owner', {
        expectedUpdatedAt: o.updatedAt,
        active: true,
      }).expect(200)
    ).body as Json;
    expect(on.active).toBe(true);
    expect(await reason()).toBe('supplier_inactive');
    await call('patch', `/suppliers/${s.id}`, 'owner', {
      expectedUpdatedAt: s.updatedAt,
      status: 'ACTIVE',
    }).expect(200);
    expect(await reason()).toBe('no_availability');
    await observe(o.id).expect(201);
    expect(await reason()).toBe('no_cost');
    await call('post', `/offers/${o.id}/costs`, 'owner', {
      costFils: 500,
      validUntil: when(1_800_000),
    }).expect(201);
    expect(await reason()).toBe('eligible');
    expect(await reason(`?at=${encodeURIComponent(when(2_000_000))}`)).toBe(
      'cost_stale',
    );
    expect(await reason(`?at=${encodeURIComponent(when(4_000_000))}`)).toBe(
      'availability_stale',
    );
    expect(await reason(`?at=${encodeURIComponent(when(-3_600_000))}`)).toBe(
      'no_availability',
    );
    for (const q of ['?at=yesterday', '?at=2026-01-01', '?other=1']) {
      await call('get', `/offers/${o.id}${q}`, 'owner').expect(400);
    }
    await observe(o.id, {
      status: 'UNAVAILABLE',
      observedAt: when(-10_000),
    }).expect(201);
    expect(await reason()).toBe('unavailable');
    await call('get', `/offers/${UUID}`, 'owner').expect(404);
  });
});
