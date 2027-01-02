import { randomBytes } from 'node:crypto';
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
  status: string;
  version: number;
  latitude: number;
  locations: { id: string; status: string }[];
  revokedAt: string | null;
  revokedBy: string | null;
};
type Method = 'get' | 'post' | 'patch';

describe('staff warehouse management (db)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;
  let sessions: SessionService;
  const t = randomBytes(3).toString('hex').toUpperCase();
  const cookie: Record<string, string> = {};
  const staff: string[] = [];
  const roles: string[] = [];
  const made = { warehouses: [] as string[], variants: [] as string[] };
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let admin = '';
  const id: Record<string, string> = {};

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async (kind = 'STAFF') => {
    const made = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ($1::app.user_kind, 'en', now()) RETURNING id`,
      [kind],
    );
    staff.push(made);
    return made;
  };
  const withRole = async (family: string) => {
    const made = await user();
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [
        `${family.slice(0, 3).toLowerCase()}_${t.toLowerCase()}_${randomBytes(2).toString('hex')}`,
        family,
      ],
    );
    roles.push(role);
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [made, role, admin],
    );
    return made;
  };
  const signIn = async (who: string) => {
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [who, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: who,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return `${STAFF}=${issued.token}`;
  };
  const call = (method: Method, path: string, who?: string, body?: unknown) => {
    const req = request(app.getHttpServer())[method](`/staff${path}`);
    if (who !== undefined) {
      req.set('Cookie', cookie[who] ?? who);
    }
    if (method !== 'get') {
      req.set('Origin', ORIGIN);
      req.set('Content-Type', 'application/json').send((body ?? {}) as object);
    }
    return req;
  };
  const code = (label: string) => `WH-${t}-${label.toUpperCase()}`;
  const warehouse = async (label: string, extra: object = {}) => {
    const res = await call('post', '/warehouses', 'owner', {
      code: code(label),
      nameAr: 'ar',
      nameEn: label,
      ...extra,
    }).expect(201);
    made.warehouses.push((res.body as Json).id);
    return res.body as Json;
  };
  const READY = {
    addressText: 'Synthetic address',
    contactPhone: '+962790000000',
    contactEmail: 'wh@example.test',
  };
  const audit = async (entity: string) =>
    (
      await db.query<{ action: string; actor_id: string }>(
        'SELECT action, actor_id FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entity],
      )
    ).rows;
  const receive = async (location: string, quantity: number) => {
    const category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`wh-${t.toLowerCase()}-${randomBytes(2).toString('hex')}`],
    );
    const product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `wh-${t.toLowerCase()}-${randomBytes(2).toString('hex')}`],
    );
    const variant = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
      [product, `WH-${t}-${randomBytes(2).toString('hex').toUpperCase()}`],
    );
    made.variants.push(variant);
    const inventory = await one(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [variant, location],
    );
    await db.query(
      'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
      [id.keeper2, location, admin],
    );
    const move = async (reason: string, delta: number) => {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.actor_id', $1, true)`, [
        id.keeper2,
      ]);
      await db.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, $3::app.stock_movement_reason, $4, 0, $5)`,
        [inventory, randomBytes(8).toString('hex'), reason, delta, id.keeper2],
      );
      await db.query('COMMIT');
    };
    await move('RECEIPT', quantity);
    return { inventory, move };
  };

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
    id.keeper = await withRole('WAREHOUSE_OPERATIONS');
    id.keeper2 = await withRole('WAREHOUSE_OPERATIONS');
    id.finance = await withRole('FINANCE');
    id.sales = await withRole('SALES');
    id.nobody = await user();
    id.customer = await user('CUSTOMER');
    for (const who of [
      'owner',
      'keeper',
      'keeper2',
      'finance',
      'sales',
      'nobody',
    ]) {
      cookie[who] = await signIn(id[who]);
    }
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    const ids = made.warehouses;
    await db.query(
      'DELETE FROM app.stock_movements WHERE inventory_id IN (SELECT i.id FROM app.inventory i JOIN app.inventory_locations l ON l.id = i.location_id WHERE l.warehouse_id = ANY($1))',
      [ids],
    );
    await db.query(
      'DELETE FROM app.inventory WHERE location_id IN (SELECT id FROM app.inventory_locations WHERE warehouse_id = ANY($1))',
      [ids],
    );
    await db.query(
      'DELETE FROM app.user_location_grants WHERE location_id IN (SELECT id FROM app.inventory_locations WHERE warehouse_id = ANY($1))',
      [ids],
    );
    await db.query(
      'DELETE FROM app.inventory_locations WHERE warehouse_id = ANY($1)',
      [ids],
    );
    await db.query('DELETE FROM app.warehouses WHERE id = ANY($1)', [ids]);
    await db.query(`DELETE FROM app.product_variants WHERE id = ANY($1)`, [
      made.variants,
    ]);
    await db.query(`DELETE FROM app.products WHERE slug LIKE $1`, [
      `wh-${t.toLowerCase()}-%`,
    ]);
    await db.query(`DELETE FROM app.categories WHERE slug LIKE $1`, [
      `wh-${t.toLowerCase()}-%`,
    ]);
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

  const OWNER_ROUTES: [Method, string][] = [
    ['post', '/warehouses'],
    ['patch', `/warehouses/${UUID}`],
    ['post', `/warehouses/${UUID}/locations`],
    ['patch', `/locations/${UUID}`],
    ['get', `/locations/${UUID}/grants`],
    ['post', `/locations/${UUID}/grants`],
    ['post', `/location-grants/${UUID}/revoke`],
  ];
  const READ_ROUTES: [Method, string][] = [
    ['get', '/warehouses'],
    ['get', `/warehouses/${UUID}`],
  ];

  it('refuses sessions and roles that lack the permission', async () => {
    for (const [method, path] of [...OWNER_ROUTES, ...READ_ROUTES]) {
      await call(method, path).expect(401);
    }
    for (const [method, path] of OWNER_ROUTES) {
      for (const who of ['keeper', 'finance', 'sales', 'nobody']) {
        const res = await call(method, path, who);
        expect({ path, who, status: res.status }).toEqual({
          path,
          who,
          status: 403,
        });
      }
    }
    for (const [method, path] of READ_ROUTES) {
      for (const who of ['finance', 'sales', 'nobody']) {
        expect((await call(method, path, who)).status).toBe(403);
      }
    }
    await call('get', '/warehouses', 'keeper').expect(200);
    await call('get', '/warehouses', 'owner').expect(200);
  });

  it('creates and lists warehouses and audits the write', async () => {
    const made = await warehouse('create', READY);
    expect(made.status).toBe('INACTIVE');
    expect(made.version).toBe(1);
    expect(made.locations).toEqual([]);
    const listed = (await call('get', '/warehouses', 'owner').expect(200))
      .body as { items: Json[] };
    expect(listed.items.map((w) => w.id)).toContain(made.id);
    const dup = await call('post', '/warehouses', 'owner', {
      code: code('create'),
      nameAr: 'ar',
      nameEn: 'x',
    }).expect(409);
    expect(dup.body).toEqual({ error: 'conflict', reason: 'code_taken' });
    expect((await audit(made.id)).map((a) => a.action)).toEqual(['create']);
  });

  it('refuses bad warehouse input', async () => {
    const bad: unknown[] = [
      {},
      { code: 'lower', nameAr: 'a', nameEn: 'b' },
      { code: 'A', nameAr: 'a', nameEn: 'b' },
      { code: code('x'), nameAr: '', nameEn: 'b' },
      { code: code('x'), nameAr: 'a', nameEn: 'b', status: 'ACTIVE' },
      { code: code('x'), nameAr: 'a', nameEn: 'b', contactPhone: '123' },
      {
        code: code('x'),
        nameAr: 'a',
        nameEn: 'b',
        contactPhone: '+0123456789',
      },
      { code: code('x'), nameAr: 'a', nameEn: 'b', contactEmail: 'nope' },
      { code: code('x'), nameAr: 'a', nameEn: 'b', latitude: 10 },
      { code: code('x'), nameAr: 'a', nameEn: 'b', latitude: 91, longitude: 0 },
      {
        code: code('x'),
        nameAr: 'a',
        nameEn: 'b',
        latitude: 0,
        longitude: 181,
      },
      {
        code: code('x'),
        nameAr: 'a',
        nameEn: 'b',
        latitude: '1',
        longitude: 2,
      },
      {
        code: code('x'),
        nameAr: 'a',
        nameEn: 'b',
        addressText: 'a'.repeat(501),
      },
    ];
    for (const body of bad) {
      const res = await call('post', '/warehouses', 'owner', body);
      expect({ body, status: res.status }).toEqual({ body, status: 400 });
    }
    const good = await warehouse('coords', {
      latitude: 29.3759,
      longitude: 47.9774,
    });
    expect(good.latitude).toBeCloseTo(29.3759, 4);
  });

  it('versions updates and enforces readiness before activation', async () => {
    const made = await warehouse('ready');
    const notReady = await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 1,
      status: 'ACTIVE',
    }).expect(409);
    expect(notReady.body).toEqual({ error: 'conflict', reason: 'not_ready' });
    const filled = (
      await call('patch', `/warehouses/${made.id}`, 'owner', {
        expectedVersion: 1,
        ...READY,
      }).expect(200)
    ).body as Json;
    expect(filled.version).toBe(2);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 1,
      nameEn: 'late',
    }).expect(409);
    const active = (
      await call('patch', `/warehouses/${made.id}`, 'owner', {
        expectedVersion: 2,
        status: 'ACTIVE',
      }).expect(200)
    ).body as Json;
    expect(active.status).toBe('ACTIVE');
    const cleared = await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 3,
      addressText: null,
    }).expect(409);
    expect(cleared.body.reason).toBe('not_ready');
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 3,
    }).expect(400);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      nameEn: 'x',
    }).expect(400);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 0,
      nameEn: 'x',
    }).expect(400);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 3,
      code: 'NEW-CODE',
    }).expect(400);
    await call('patch', `/warehouses/${UUID}`, 'owner', {
      expectedVersion: 1,
      nameEn: 'x',
    }).expect(404);
    expect((await audit(made.id)).map((a) => a.action)).toEqual([
      'create',
      'update',
      'update',
    ]);
  });

  it('lets only one of two concurrent updates win', async () => {
    const made = await warehouse('race');
    const results = await Promise.all(
      ['A', 'B'].map((name) =>
        call('patch', `/warehouses/${made.id}`, 'owner', {
          expectedVersion: 1,
          nameEn: name,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
  });

  it('manages locations and refuses to retire one that holds stock', async () => {
    const made = await warehouse('loc', READY);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 1,
      status: 'ACTIVE',
    }).expect(200);
    const a1 = (
      await call('post', `/warehouses/${made.id}/locations`, 'owner', {
        code: 'A1',
      }).expect(201)
    ).body as Json;
    expect(a1.status).toBe('ACTIVE');
    const dup = await call(
      'post',
      `/warehouses/${made.id}/locations`,
      'owner',
      { code: 'A1' },
    ).expect(409);
    expect(dup.body.reason).toBe('code_taken');
    for (const bad of [
      {},
      { code: 'lower' },
      { code: '' },
      { code: 'A1', extra: 1 },
      { code: '-A' },
    ]) {
      await call(
        'post',
        `/warehouses/${made.id}/locations`,
        'owner',
        bad,
      ).expect(400);
    }
    await call('post', `/warehouses/${UUID}/locations`, 'owner', {
      code: 'A1',
    }).expect(404);
    const stock = await receive(a1.id, 3);
    const busy = await call('patch', `/locations/${a1.id}`, 'owner', {
      status: 'INACTIVE',
    }).expect(409);
    expect(busy.body).toEqual({ error: 'conflict', reason: 'holds_stock' });
    const busyWarehouse = await call(
      'patch',
      `/warehouses/${made.id}`,
      'owner',
      {
        expectedVersion: 2,
        status: 'INACTIVE',
      },
    ).expect(409);
    expect(busyWarehouse.body.reason).toBe('holds_stock');
    await stock.move('ADJUSTMENT', -3);
    const off = await call('patch', `/locations/${a1.id}`, 'owner', {
      status: 'INACTIVE',
    }).expect(200);
    expect(off.body.status).toBe('INACTIVE');
    await call('patch', `/locations/${a1.id}`, 'owner', {
      status: 'INACTIVE',
    }).expect(200);
    await call('patch', `/locations/${a1.id}`, 'owner', {
      status: 'NOPE',
    }).expect(400);
    await call('patch', `/locations/${UUID}`, 'owner', {
      status: 'ACTIVE',
    }).expect(404);
    await call('patch', `/warehouses/${made.id}`, 'owner', {
      expectedVersion: 2,
      status: 'INACTIVE',
    }).expect(200);
    expect((await audit(a1.id)).map((a) => a.action)).toEqual([
      'create',
      'update',
    ]);
  });

  it('grants and revokes location access and limits what a keeper sees', async () => {
    const made = await warehouse('grant');
    const here = (
      await call('post', `/warehouses/${made.id}/locations`, 'owner', {
        code: 'G1',
      }).expect(201)
    ).body as Json;
    const other = (
      await call('post', `/warehouses/${made.id}/locations`, 'owner', {
        code: 'G2',
      }).expect(201)
    ).body as Json;
    const seen = async () =>
      (await call('get', '/warehouses', 'keeper').expect(200)).body as {
        items: Json[];
      };
    expect((await seen()).items.map((w) => w.id)).not.toContain(made.id);
    await call('get', `/warehouses/${made.id}`, 'keeper').expect(404);
    const granted = (
      await call('post', `/locations/${here.id}/grants`, 'owner', {
        userId: id.keeper,
      }).expect(201)
    ).body as Json;
    expect(granted.revokedAt).toBeNull();
    const mine = (await seen()).items.find((w) => w.id === made.id) as Json;
    expect(mine.locations.map((l) => l.id)).toEqual([here.id]);
    expect(mine.locations.map((l) => l.id)).not.toContain(other.id);
    const detail = (
      await call('get', `/warehouses/${made.id}`, 'keeper').expect(200)
    ).body as Json;
    expect(detail.locations).toHaveLength(1);
    const full = (
      await call('get', `/warehouses/${made.id}`, 'owner').expect(200)
    ).body as Json;
    expect(full.locations).toHaveLength(2);
    const dup = await call('post', `/locations/${here.id}/grants`, 'owner', {
      userId: id.keeper,
    }).expect(409);
    expect(dup.body.reason).toBe('already_granted');
    expect(
      (
        await call('post', `/locations/${here.id}/grants`, 'owner', {
          userId: id.customer,
        }).expect(409)
      ).body.reason,
    ).toBe('not_staff');
    expect(
      (
        await call('post', `/locations/${here.id}/grants`, 'owner', {
          userId: UUID,
        }).expect(409)
      ).body.reason,
    ).toBe('not_staff');
    expect(
      (
        await call('post', `/locations/${here.id}/grants`, 'owner', {
          userId: id.owner,
        }).expect(409)
      ).body.reason,
    ).toBe('self_grant');
    for (const bad of [{}, { userId: 'x' }, { userId: id.keeper, extra: 1 }]) {
      await call('post', `/locations/${here.id}/grants`, 'owner', bad).expect(
        400,
      );
    }
    await call('post', `/locations/${UUID}/grants`, 'owner', {
      userId: id.keeper,
    }).expect(404);
    const listed = (
      await call('get', `/locations/${here.id}/grants`, 'owner').expect(200)
    ).body as { items: Json[] };
    expect(listed.items.map((g) => g.id)).toEqual([granted.id]);
    await call('get', `/locations/${UUID}/grants`, 'owner').expect(404);
    const revoked = (
      await call(
        'post',
        `/location-grants/${granted.id}/revoke`,
        'owner',
      ).expect(200)
    ).body as Json;
    expect(revoked.revokedBy).toBe(id.owner);
    expect(
      (
        await call(
          'post',
          `/location-grants/${granted.id}/revoke`,
          'owner',
        ).expect(409)
      ).body.reason,
    ).toBe('already_revoked');
    await call('post', `/location-grants/${UUID}/revoke`, 'owner').expect(404);
    await call('get', '/warehouses', 'keeper').expect(401);
    const again = await sessions.create({
      userId: id.keeper,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    cookie.keeper = `${STAFF}=${again.token}`;
    expect((await seen()).items.map((w) => w.id)).not.toContain(made.id);
    await call('get', `/warehouses/${made.id}`, 'keeper').expect(404);
    expect((await audit(granted.id)).map((a) => a.action)).toEqual([
      'grant',
      'revoke',
    ]);
  });
});
