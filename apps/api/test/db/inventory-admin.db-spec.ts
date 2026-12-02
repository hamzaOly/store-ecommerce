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
  movement: { id: string; deltaOnHand: number; inventoryId: string };
  replayed: boolean;
  items: {
    onHand: number;
    reserved: number;
    available: number;
    locationId: string;
    inventoryId: string;
  }[];
  total: number;
  mismatches: { inventoryId: string }[];
};

describe('staff inventory journal (db)', () => {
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
  let wh = '';
  let loc1 = '';
  let loc2 = '';
  let loc3 = '';
  let category = '';
  let product = '';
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
    return made;
  };
  const session = async (who: string) => {
    const issued = await sessions.create({
      userId: who,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return `${STAFF}=${issued.token}`;
  };
  const grant = (who: string, location: string) =>
    db.query(
      'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
      [who, location, admin],
    );
  const get = (path: string, who?: string) => {
    const req = request(app.getHttpServer()).get(`/staff/inventory${path}`);
    if (who !== undefined) {
      req.set('Cookie', cookie[who]);
    }
    return req;
  };
  const move = (body: object, who = 'keeper') =>
    request(app.getHttpServer())
      .post('/staff/inventory/movements')
      .set('Cookie', cookie[who])
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(body);
  const variant = async (mode = 'WAREHOUSE', status = 'ACTIVE') => {
    const made = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, status, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, $4::app.catalog_status, now()) RETURNING id`,
      [
        product,
        `INV-${t.toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`,
        mode,
        status,
      ],
    );
    variants.push(made);
    return made;
  };
  const body = (variantId: string, locationId: string, extra: object = {}) => ({
    variantId,
    locationId,
    reason: 'RECEIPT',
    delta: 5,
    operationKey: randomUUID(),
    ...extra,
  });
  const sum = async (variantId: string, locationId: string) =>
    (
      await db.query<{ on_hand: number; moved: string }>(
        `SELECT i.on_hand, coalesce((SELECT sum(delta_on_hand) FROM app.stock_movements WHERE inventory_id = i.id), 0)::text AS moved
           FROM app.inventory i WHERE i.variant_id = $1 AND i.location_id = $2`,
        [variantId, locationId],
      )
    ).rows[0];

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
    id.nobody = await user();
    for (const who of ['owner', 'keeper', 'keeper2', 'finance', 'nobody']) {
      await db.query(
        `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
        [id[who], randomBytes(40)],
      );
      cookie[who] = await session(id[who]);
    }
    wh = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`INV-${t.toUpperCase()}`],
    );
    loc1 = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [wh],
    );
    loc2 = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A2') RETURNING id`,
      [wh],
    );
    loc3 = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code, status) VALUES ($1, 'A3', 'INACTIVE') RETURNING id`,
      [wh],
    );
    category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`inv-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `inv-${t}`],
    );
    await grant(id.keeper, loc1);
    await grant(id.keeper, loc3);
    await grant(id.keeper2, loc2);
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    const inv = `(SELECT id FROM app.inventory WHERE location_id IN ($1, $2, $3))`;
    const places = [loc1, loc2, loc3];
    await db.query(
      `DELETE FROM app.stock_movements WHERE inventory_id IN ${inv}`,
      places,
    );
    await db.query('DELETE FROM app.inventory WHERE location_id = ANY($1)', [
      places,
    ]);
    await db.query(
      'DELETE FROM app.user_location_grants WHERE location_id = ANY($1)',
      [places],
    );
    await db.query(
      'DELETE FROM app.inventory_locations WHERE warehouse_id = $1',
      [wh],
    );
    await db.query('DELETE FROM app.warehouses WHERE id = $1', [wh]);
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

  it('refuses sessions and roles without stock authority', async () => {
    const routes: ['get' | 'post', string][] = [
      ['get', ''],
      ['get', '/movements'],
      ['post', '/movements'],
      ['get', '/reconciliation'],
    ];
    for (const [method, path] of routes) {
      const bare = request(app.getHttpServer())[method](
        `/staff/inventory${path}`,
      );
      const sent = await bare
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send({});
      expect(sent.status).toBe(401);
      for (const who of ['finance', 'nobody']) {
        const res =
          method === 'get' ? await get(path, who) : await move({}, who);
        expect({ path, who, status: res.status }).toEqual({
          path,
          who,
          status: 403,
        });
      }
    }
    await get('/reconciliation', 'keeper').expect(403);
    await get('/reconciliation', 'owner').expect(200);
  });

  it('records receipts and adjustments and keeps balance equal to the journal', async () => {
    const v = await variant();
    const first = (
      await move(body(v, loc1, { reason: 'INITIAL', delta: 10 })).expect(201)
    ).body as Json;
    expect(first.replayed).toBe(false);
    expect(first.movement.deltaOnHand).toBe(10);
    await move(body(v, loc1, { delta: 4, note: 'delivery' })).expect(201);
    await move(body(v, loc1, { reason: 'ADJUSTMENT', delta: -3 })).expect(201);
    const row = await sum(v, loc1);
    expect(row.on_hand).toBe(11);
    expect(row.moved).toBe('11');
    const list = (await get(`?variantId=${v}`, 'keeper').expect(200))
      .body as Json;
    expect(list.items).toHaveLength(1);
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({
      onHand: 11,
      reserved: 0,
      available: 11,
    });
    const log = (
      await get(`/movements?variantId=${v}&limit=2`, 'keeper').expect(200)
    ).body as Json;
    expect(log.items).toHaveLength(2);
    expect(log.total).toBe(3);
    const audited = await db.query(
      'SELECT action FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
      [first.movement.inventoryId],
    );
    expect(audited.rows.map((r: { action: string }) => r.action)).toEqual([
      'stock.initial',
      'stock.receipt',
      'stock.adjustment',
    ]);
  });

  it('refuses a write-off below the stock or the reserved quantity', async () => {
    const v = await variant();
    await move(body(v, loc1, { delta: 6 })).expect(201);
    const over = await move(
      body(v, loc1, { reason: 'ADJUSTMENT', delta: -7 }),
    ).expect(409);
    expect(over.body).toEqual({
      error: 'conflict',
      reason: 'insufficient_stock',
    });
    const inventory = (
      await db.query<{ id: string }>(
        'SELECT id FROM app.inventory WHERE variant_id = $1',
        [v],
      )
    ).rows[0].id;
    await db.query('UPDATE app.inventory SET reserved = 4 WHERE id = $1', [
      inventory,
    ]);
    const held = await move(
      body(v, loc1, { reason: 'ADJUSTMENT', delta: -3 }),
    ).expect(409);
    expect(held.body.reason).toBe('insufficient_stock');
    await move(body(v, loc1, { reason: 'ADJUSTMENT', delta: -2 })).expect(201);
    const list = (await get(`?variantId=${v}`, 'owner').expect(200))
      .body as Json;
    expect(list.items[0]).toMatchObject({
      onHand: 4,
      reserved: 4,
      available: 0,
    });
  });

  it('replays the same operation key and refuses a different payload or actor', async () => {
    const v = await variant();
    const request1 = body(v, loc1, {
      delta: 3,
      operationKey: `op-${randomUUID()}`,
    });
    const made = (await move(request1).expect(201)).body as Json;
    const again = (await move(request1).expect(200)).body as Json;
    expect(again.replayed).toBe(true);
    expect(again.movement.id).toBe(made.movement.id);
    expect((await sum(v, loc1)).on_hand).toBe(3);
    const changed = await move({ ...request1, delta: 4 }).expect(409);
    expect(changed.body.reason).toBe('operation_key_conflict');
    const other = await move({ ...request1, locationId: loc2 }).expect(409);
    expect(other.body.reason).toBe('operation_key_conflict');
    const stolen = await move(request1, 'keeper2').expect(409);
    expect(stolen.body.reason).toBe('operation_key_conflict');
  });

  it('refuses bad input', async () => {
    const v = await variant();
    const good = body(v, loc1);
    const bad: object[] = [
      {},
      { ...good, reason: 'SALE' },
      { ...good, reason: 'RESERVE' },
      { ...good, delta: 0 },
      { ...good, delta: 1.5 },
      { ...good, delta: '5' },
      { ...good, delta: 1_000_001 },
      { ...good, delta: -1 },
      { ...good, reason: 'INITIAL', delta: -1 },
      { ...good, operationKey: 'short' },
      { ...good, operationKey: 'has space in key' },
      { ...good, note: 'n'.repeat(501) },
      { ...good, variantId: 'nope' },
      { ...good, locationId: 'nope' },
      { ...good, extra: 1 },
    ];
    for (const item of bad) {
      const res = await move(item);
      expect({ item, status: res.status }).toEqual({ item, status: 400 });
    }
    await move(body(UUID, loc1)).expect(404);
    await move(body(v, UUID)).expect(404);
    for (const query of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'variantId=x',
      'other=1',
    ]) {
      await get(`?${query}`, 'owner').expect(400);
    }
    await get('/movements?other=1', 'owner').expect(400);
  });

  it('applies the grant, source mode, location and archive rules', async () => {
    const v = await variant();
    const noGrant = await move(body(v, loc2));
    expect(noGrant.status).toBe(403);
    expect((await move(body(v, loc1), 'owner')).status).toBe(403);
    const drop = await variant('DROPSHIPPING');
    expect((await move(body(drop, loc1)).expect(409)).body.reason).toBe(
      'dropshipping_variant',
    );
    const inactive = await move(body(v, loc3)).expect(409);
    expect(inactive.body.reason).toBe('location_inactive');
    const archived = await variant('WAREHOUSE', 'ARCHIVED');
    expect((await move(body(archived, loc1)).expect(409)).body.reason).toBe(
      'variant_archived',
    );
    await move(body(v, loc1, { delta: 2 })).expect(201);
    await db.query(
      "UPDATE app.product_variants SET status = 'ARCHIVED' WHERE id = $1",
      [v],
    );
    await move(body(v, loc1, { reason: 'ADJUSTMENT', delta: -2 })).expect(201);
  });

  it('shows a keeper only the granted locations and the owner everything', async () => {
    const v = await variant();
    await move(body(v, loc1, { delta: 2 })).expect(201);
    await move(body(v, loc2, { delta: 3 }), 'keeper2').expect(201);
    const mine = (await get(`?variantId=${v}`, 'keeper').expect(200))
      .body as Json;
    expect(mine.items.map((i) => i.locationId)).toEqual([loc1]);
    const theirs = (await get(`?variantId=${v}`, 'keeper2').expect(200))
      .body as Json;
    expect(theirs.items.map((i) => i.locationId)).toEqual([loc2]);
    const all = (await get(`?variantId=${v}`, 'owner').expect(200))
      .body as Json;
    expect(all.items.map((i) => i.locationId).sort()).toEqual(
      [loc1, loc2].sort(),
    );
    const hidden = (
      await get(`/movements?locationId=${loc2}`, 'keeper').expect(200)
    ).body as Json;
    expect(hidden.items).toHaveLength(0);
    const inventory =
      all.items.find((i) => i.locationId === loc2)?.inventoryId ?? '';
    expect(
      (
        (await get(`/movements?inventoryId=${inventory}`, 'keeper').expect(200))
          .body as Json
      ).total,
    ).toBe(0);
    expect(
      (
        (await get(`/movements?inventoryId=${inventory}`, 'owner').expect(200))
          .body as Json
      ).total,
    ).toBe(1);
  });

  it('stops showing a location once the grant is revoked', async () => {
    const v = await variant();
    await move(body(v, loc1, { delta: 2 })).expect(201);
    await grant(id.keeper2, loc1);
    const seen = async () =>
      ((await get(`?variantId=${v}`, 'keeper2').expect(200)).body as Json)
        .items;
    expect((await seen()).map((i) => i.locationId)).toEqual([loc1]);
    await db.query(
      'UPDATE app.user_location_grants SET revoked_by = $1, revoked_at = now() WHERE user_id = $2 AND location_id = $3',
      [admin, id.keeper2, loc1],
    );
    await get(`?variantId=${v}`, 'keeper2').expect(401);
    cookie.keeper2 = await session(id.keeper2);
    expect(await seen()).toEqual([]);
  });

  it('keeps balances exact under concurrent receipts and write-offs', async () => {
    const v = await variant();
    const receipts = await Promise.all(
      Array.from({ length: 20 }, () => move(body(v, loc1, { delta: 1 }))),
    );
    expect(receipts.every((r) => r.status === 201)).toBe(true);
    expect(await sum(v, loc1)).toEqual({ on_hand: 20, moved: '20' });
    const drain = await Promise.all(
      Array.from({ length: 25 }, () =>
        move(body(v, loc1, { reason: 'ADJUSTMENT', delta: -1 })),
      ),
    );
    expect(drain.filter((r) => r.status === 201)).toHaveLength(20);
    expect(drain.filter((r) => r.status === 409)).toHaveLength(5);
    expect(await sum(v, loc1)).toEqual({ on_hand: 0, moved: '0' });
    const key = `same-${randomUUID()}`;
    const same = await Promise.all(
      Array.from({ length: 6 }, () =>
        move(body(v, loc1, { delta: 2, operationKey: key })),
      ),
    );
    expect(same.filter((r) => r.status === 201)).toHaveLength(1);
    expect(same.filter((r) => r.status === 200)).toHaveLength(5);
    expect(await sum(v, loc1)).toEqual({ on_hand: 2, moved: '2' });
  });

  it('reports a forged balance on a row that has no movements', async () => {
    const v = await variant();
    const inventory = await one(
      'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
      [v, loc2],
    );
    const lone = (await get('/reconciliation', 'owner').expect(200))
      .body as Json;
    expect(lone.mismatches.map((m) => m.inventoryId)).not.toContain(inventory);
    await db.query('UPDATE app.inventory SET on_hand = 3 WHERE id = $1', [
      inventory,
    ]);
    const forged = (await get('/reconciliation', 'owner').expect(200))
      .body as Json;
    expect(
      forged.mismatches.find((m) => m.inventoryId === inventory),
    ).toMatchObject({
      onHand: 3,
      journalOnHand: 0,
    });
    await db.query('UPDATE app.inventory SET on_hand = 0 WHERE id = $1', [
      inventory,
    ]);
  });

  it('reports a balance that differs from its journal', async () => {
    const v = await variant();
    const made = (await move(body(v, loc1, { delta: 5 })).expect(201))
      .body as Json;
    const clean = (await get('/reconciliation', 'owner').expect(200))
      .body as Json;
    expect(clean.mismatches.map((m) => m.inventoryId)).not.toContain(
      made.movement.inventoryId,
    );
    await db.query(
      'UPDATE app.inventory SET on_hand = on_hand + 1 WHERE id = $1',
      [made.movement.inventoryId],
    );
    try {
      const forged = (await get('/reconciliation', 'owner').expect(200))
        .body as Json;
      const found = forged.mismatches.find(
        (m) => m.inventoryId === made.movement.inventoryId,
      );
      expect(found).toMatchObject({ onHand: 6, journalOnHand: 5 });
    } finally {
      await db.query(
        'UPDATE app.inventory SET on_hand = on_hand - 1 WHERE id = $1',
        [made.movement.inventoryId],
      );
    }
    await db.query('UPDATE app.inventory SET reserved = 1 WHERE id = $1', [
      made.movement.inventoryId,
    ]);
    try {
      const forgedReserved = (await get('/reconciliation', 'owner').expect(200))
        .body as Json;
      expect(
        forgedReserved.mismatches.find(
          (m) => m.inventoryId === made.movement.inventoryId,
        ),
      ).toMatchObject({ reserved: 1, journalReserved: 0, onHand: 5 });
    } finally {
      await db.query('UPDATE app.inventory SET reserved = 0 WHERE id = $1', [
        made.movement.inventoryId,
      ]);
    }
    const healed = (await get('/reconciliation', 'owner').expect(200))
      .body as Json;
    expect(healed.mismatches.map((m) => m.inventoryId)).not.toContain(
      made.movement.inventoryId,
    );
  });
});
