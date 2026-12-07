import { createHash, randomBytes } from 'node:crypto';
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

type Json = {
  error?: string;
  version: number;
  reservationMinutes: number;
  settlementWindowMinutes: number;
  activeFrom: string;
  items: {
    version: number;
    reservationMinutes?: number;
    settlementWindowMinutes?: number;
  }[];
};

describe('order and payment policy settings (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const t = randomBytes(4).toString('hex');
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let app: INestApplication<App>;
  let sessions: SessionService;
  let admin = '';
  const staff: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const staffIds: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const past = () => new Date(Date.now() - 180_000).toISOString();

  const staffUser = async (name: string, family: string) => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [`po_${name}_${t}`, family],
    );
    staffIds.push(id);
    ids[name] = id;
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [id, role, admin],
    );
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [id, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: id,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    staff[name] = `${STAFF}=${issued.token}`;
  };

  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path);
    return cookie === undefined ? req : req.set('Cookie', cookie);
  };
  const post = (path: string, body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer())
      .post(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const order = (extra: object = {}) => ({
    reservationMinutes: 60,
    extensionMinutes: 30,
    maxExtensions: 2,
    maxOpenOrdersPerUser: 50,
    activeFrom: past(),
    ...extra,
  });

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    admin = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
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
    await staffUser('owner', 'STORE_OWNER');
    await staffUser('finance', 'FINANCE');
    await staffUser('sales', 'SALES');
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    await db.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      staffIds,
    ]);
    await db.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [staffIds],
    );
    await db.query('DELETE FROM app.user_roles WHERE user_id = ANY($1)', [
      staffIds,
    ]);
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`po_%_${t}`]);
    await app.close();
    await db.end();
  });

  it('lets the store owner set the hold time and the settlement window', async () => {
    const made = (
      await post(
        '/staff/config/order-policy',
        order({
          reservationMinutes: 15,
          activeFrom: new Date(Date.now() + 3_600_000)
            .toISOString()
            .replace(/\.\d{3}Z$/, 'Z'),
        }),
        staff.owner,
      ).expect(201)
    ).body as Json;
    expect(made.reservationMinutes).toBe(15);
    const row = await db.query<{
      reservation_minutes: number;
      created_by: string;
    }>(
      'SELECT reservation_minutes, created_by FROM app.order_policies WHERE version = $1',
      [made.version],
    );
    expect(row.rows[0]).toEqual({
      reservation_minutes: 15,
      created_by: ids.owner,
    });
    const listed = (
      await get('/staff/config/order-policy', staff.owner).expect(200)
    ).body as Json;
    expect(
      listed.items.some(
        (i) => i.version === made.version && i.reservationMinutes === 15,
      ),
    ).toBe(true);
    await post(
      '/staff/config/order-policy',
      order({ reservationMinutes: 60 }),
      staff.owner,
    ).expect(201);

    const givenPay = new Date(Date.now() + 3_600_000).toISOString();
    const pay = (
      await post(
        '/staff/config/payment-policy',
        { settlementWindowMinutes: 420, activeFrom: givenPay },
        staff.owner,
      ).expect(201)
    ).body as Json;
    expect(pay.activeFrom).toBe(givenPay);
    expect(pay.settlementWindowMinutes).toBe(420);
    const payRow = await db.query<{ settlement_window_minutes: number }>(
      'SELECT settlement_window_minutes FROM app.payment_policies WHERE version = $1',
      [pay.version],
    );
    expect(payRow.rows[0].settlement_window_minutes).toBe(420);
    const payList = (
      await get('/staff/config/payment-policy', staff.owner).expect(200)
    ).body as Json;
    expect(
      payList.items.some(
        (i) => i.version === pay.version && i.settlementWindowMinutes === 420,
      ),
    ).toBe(true);
    for (const kind of ['order_policy', 'payment_policy']) {
      expect(
        Number(
          (
            await db.query<{ n: string }>(
              `SELECT count(*) AS n FROM app.audit_logs WHERE actor_id = $1 AND entity_type = $2 AND action = 'policy.create'`,
              [ids.owner, kind],
            )
          ).rows[0].n,
        ),
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('numbers versions one after another even when requests arrive together', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        post(
          '/staff/config/payment-policy',
          { settlementWindowMinutes: 420, activeFrom: past() },
          staff.owner,
        ),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const versions = results
      .map((r) => (r.body as Json).version)
      .sort((a, b) => a - b);
    expect(new Set(versions).size).toBe(4);
    expect(versions[3] - versions[0]).toBe(3);
  });

  it('refuses everyone but the store owner, and a stale second factor', async () => {
    for (const who of ['finance', 'sales']) {
      await get('/staff/config/order-policy', staff[who]).expect(403);
      await post('/staff/config/order-policy', order(), staff[who]).expect(403);
      await post(
        '/staff/config/payment-policy',
        { settlementWindowMinutes: 60 },
        staff[who],
      ).expect(403);
    }
    await get('/staff/config/order-policy').expect(401);
    await post('/staff/config/payment-policy', {
      settlementWindowMinutes: 60,
    }).expect(401);
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, mfa_at, last_seen_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() - interval '1 day', now() + interval '1 hour', now() - interval '1 day', now())`,
      [ids.owner, createHash('sha256').update(token).digest()],
    );
    const stale = `${STAFF}=${token}`;
    for (const res of [
      await get('/staff/config/order-policy', stale),
      await post('/staff/config/order-policy', order(), stale),
      await post(
        '/staff/config/payment-policy',
        { settlementWindowMinutes: 60 },
        stale,
      ),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'step_up_required' });
    }
  });

  it('checks every value', async () => {
    const path = '/staff/config/order-policy';
    for (const bad of [
      { reservationMinutes: 0 },
      { reservationMinutes: 10_081 },
      { reservationMinutes: 1.5 },
      { reservationMinutes: '15' },
      { extensionMinutes: 0 },
      { maxExtensions: -1 },
      { maxExtensions: 21 },
      { maxOpenOrdersPerUser: 0 },
      { maxOpenOrdersPerUser: 101 },
      { activeFrom: 'tomorrow' },
      { activeFrom: '2026-12-03' },
      { activeFrom: 5 },
      { extra: 1 },
    ]) {
      await post(path, order(bad), staff.owner).expect(400);
    }
    const missing: Record<string, unknown> = order();
    delete missing.extensionMinutes;
    await post(path, missing, staff.owner).expect(400);
    const now = (
      await post(path, order({ activeFrom: undefined }), staff.owner).expect(
        201,
      )
    ).body as Json;
    expect(Math.abs(Date.now() - Date.parse(now.activeFrom))).toBeLessThan(
      60_000,
    );
    await db.query('DELETE FROM app.order_policies WHERE version = $1', [
      now.version,
    ]);
    const payPath = '/staff/config/payment-policy';
    const soon = (
      await post(payPath, { settlementWindowMinutes: 420 }, staff.owner).expect(
        201,
      )
    ).body as Json;
    expect(Math.abs(Date.now() - Date.parse(soon.activeFrom))).toBeLessThan(
      60_000,
    );
    await db.query('DELETE FROM app.payment_policies WHERE version = $1', [
      soon.version,
    ]);
    for (const bad of [
      { settlementWindowMinutes: 0 },
      { settlementWindowMinutes: 43_201 },
      { settlementWindowMinutes: 1.5 },
      { settlementWindowMinutes: '420' },
      {},
      { settlementWindowMinutes: 420, extra: 1 },
    ]) {
      await post(payPath, bad, staff.owner).expect(400);
    }
  });
});
