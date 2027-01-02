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
const PAYEE = 'SYNTHETIC-PAYEE-ACCOUNT-0001\nHolder: Synthetic Holder';

type Json = {
  error?: string;
  id: string;
  code: string;
  version: number;
  active: boolean;
  payee?: string;
  items: {
    code: string;
    version?: number;
    active?: boolean;
    payee?: string;
    nameEn: string;
  }[];
};

describe('wallet methods (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const t = randomBytes(3).toString('hex');
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let app: INestApplication<App>;
  let sessions: SessionService;
  let admin = '';
  const staff: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const staffIds: string[] = [];
  const code = (name: string) => `${name}-${t}`;

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;

  const staffUser = async (name: string, family: string) => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [`wm_${name}_${t}`, family],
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
  const wallet = (name: string, extra: object = {}) => ({
    code: code(name),
    nameAr: 'محفظة تجريبية',
    nameEn: `Synthetic wallet ${name}`,
    active: true,
    payee: PAYEE,
    ...extra,
  });
  const mine = (items: Json['items']) =>
    items.filter((i) => i.code.endsWith(`-${t}`));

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
    await db.query('DELETE FROM app.roles WHERE code LIKE $1', [`wm_%_${t}`]);
    await app.close();
    await db.end();
  });

  it('lets the store owner add versions of a wallet without ever returning the payee', async () => {
    const first = await post(
      '/staff/config/wallet-methods',
      wallet('alpha'),
      staff.owner,
    ).expect(201);
    expect(first.body).toMatchObject({
      code: code('alpha'),
      version: 1,
      active: true,
    });
    expect(JSON.stringify(first.body)).not.toContain('SYNTHETIC-PAYEE');
    expect(Object.keys(first.body as object)).not.toContain('payee');
    const second = await post(
      '/staff/config/wallet-methods',
      wallet('alpha', { nameEn: 'Renamed' }),
      staff.owner,
    ).expect(201);
    expect((second.body as Json).version).toBe(2);
    const listed = (
      await get('/staff/config/wallet-methods', staff.owner).expect(200)
    ).body as Json;
    expect(mine(listed.items).map((i) => [i.code, i.version])).toEqual([
      [code('alpha'), 2],
      [code('alpha'), 1],
    ]);
    expect(JSON.stringify(listed)).not.toContain('SYNTHETIC-PAYEE');
    const row = await db.query<{
      payee_ciphertext: Buffer;
      payee_key_version: number;
      created_by: string;
    }>(
      'SELECT payee_ciphertext, payee_key_version, created_by FROM app.wallet_methods WHERE code = $1 AND version = 1',
      [code('alpha')],
    );
    expect(
      row.rows[0].payee_ciphertext.includes(Buffer.from('SYNTHETIC-PAYEE')),
    ).toBe(false);
    expect(row.rows[0].payee_key_version).toBeGreaterThan(0);
    expect(row.rows[0].created_by).toBe(ids.owner);
    const audit = await db.query<{ details: object }>(
      `SELECT details FROM app.audit_logs WHERE actor_id = $1 AND action = 'wallet.create' AND details->>'code' = $2`,
      [ids.owner, code('alpha')],
    );
    expect(audit.rows).toHaveLength(2);
    expect(JSON.stringify(audit.rows)).not.toContain('SYNTHETIC');
  });

  it('shows Finance the active wallets with their payee details and audits each look', async () => {
    await post(
      '/staff/config/wallet-methods',
      wallet('beta'),
      staff.owner,
    ).expect(201);
    await post(
      '/staff/config/wallet-methods',
      wallet('gamma'),
      staff.owner,
    ).expect(201);
    await post(
      '/staff/config/wallet-methods',
      wallet('gamma', { active: false }),
      staff.owner,
    ).expect(201);
    const before = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.audit_logs WHERE actor_id = $1 AND action = 'wallet.payee_view'`,
      [ids.finance],
    );
    const res = (
      await get('/staff/finance/wallet-methods', staff.finance).expect(200)
    ).body as Json;
    const shown = mine(res.items);
    expect(shown.map((i) => i.code).sort()).toEqual([
      code('alpha'),
      code('beta'),
    ]);
    expect(shown.every((i) => i.payee === PAYEE)).toBe(true);
    expect(shown.find((i) => i.code === code('alpha'))?.version).toBe(2);
    expect(shown.find((i) => i.code === code('alpha'))?.nameEn).toBe('Renamed');
    const after = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.audit_logs WHERE actor_id = $1 AND action = 'wallet.payee_view'`,
      [ids.finance],
    );
    expect(Number(after.rows[0].n) - Number(before.rows[0].n)).toBe(
      res.items.filter((i) => i.code !== 'paypal').length,
    );
    const detail = await db.query<{ details: object }>(
      `SELECT details FROM app.audit_logs WHERE actor_id = $1 AND action = 'wallet.payee_view' ORDER BY occurred_at DESC LIMIT 1`,
      [ids.finance],
    );
    expect(JSON.stringify(detail.rows)).not.toContain('SYNTHETIC');
    await get('/staff/finance/wallet-methods', staff.owner).expect(200);
    await db.query(
      `INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by)
       VALUES ($1, 1, 'ar', 'Unreadable', true, $2, 1, now(), $3)`,
      [code('broken'), randomBytes(60), admin],
    );
    const withBroken = (
      await get('/staff/finance/wallet-methods', staff.finance).expect(200)
    ).body as Json;
    expect(
      mine(withBroken.items).find((i) => i.code === code('broken'))?.payee,
    ).toBeNull();
    expect(
      mine(withBroken.items).find((i) => i.code === code('beta'))?.payee,
    ).toBe(PAYEE);
    await get('/staff/finance/wallet-methods', staff.sales).expect(403);
    await get('/staff/finance/wallet-methods').expect(401);
  });

  it('offers customers the names of the active wallets only', async () => {
    const res = await get('/payment-methods').expect(200);
    const body = res.body as Json;
    const shown = mine(body.items);
    expect(shown.map((i) => i.code).sort()).toEqual([
      code('alpha'),
      code('beta'),
      code('broken'),
    ]);
    for (const item of shown) {
      expect(Object.keys(item).sort()).toEqual(['code', 'nameAr', 'nameEn']);
    }
    expect(JSON.stringify(body)).not.toContain('SYNTHETIC');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('keeps wallet settings to the store owner with a fresh second factor', async () => {
    for (const who of ['finance', 'sales']) {
      await get('/staff/config/wallet-methods', staff[who]).expect(403);
      await post(
        '/staff/config/wallet-methods',
        wallet('delta'),
        staff[who],
      ).expect(403);
    }
    await get('/staff/config/wallet-methods').expect(401);
    await post('/staff/config/wallet-methods', wallet('delta')).expect(401);
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, mfa_at, last_seen_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() - interval '1 day', now() + interval '1 hour', now() - interval '1 day', now())`,
      [ids.owner, createHash('sha256').update(token).digest()],
    );
    const stale = `${STAFF}=${token}`;
    for (const res of [
      await get('/staff/config/wallet-methods', stale),
      await post('/staff/config/wallet-methods', wallet('delta'), stale),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'step_up_required' });
    }
    expect(
      Number(
        (
          await db.query<{ n: string }>(
            'SELECT count(*) AS n FROM app.wallet_methods WHERE code = $1',
            [code('delta')],
          )
        ).rows[0].n,
      ),
    ).toBe(0);
  });

  it('checks every value', async () => {
    for (const bad of [
      { code: '' },
      { code: 'Upper' },
      { code: '-start' },
      { code: 'has space' },
      { code: 'x'.repeat(65) },
      { nameAr: '' },
      { nameAr: `a${String.fromCharCode(9)}b` },
      { nameEn: 'x'.repeat(201) },
      { nameEn: `a${String.fromCharCode(10)}b` },
      { active: 'yes' },
      { active: undefined },
      { payee: '' },
      { payee: ' leading' },
      { payee: 'trailing ' },
      { payee: 'x'.repeat(501) },
      { payee: `a${String.fromCharCode(0)}b` },
      { payee: 5 },
      { extra: 1 },
    ]) {
      await post(
        '/staff/config/wallet-methods',
        wallet('bad', bad),
        staff.owner,
      ).expect(400);
    }
    expect(
      Number(
        (
          await db.query<{ n: string }>(
            'SELECT count(*) AS n FROM app.wallet_methods WHERE code = $1',
            [code('bad')],
          )
        ).rows[0].n,
      ),
    ).toBe(0);
    await post(
      '/staff/config/wallet-methods',
      wallet('okay', { payee: 'x'.repeat(500) }),
      staff.owner,
    ).expect(201);
  });

  it('numbers versions one after another when requests arrive together', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        post('/staff/config/wallet-methods', wallet('race'), staff.owner),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const versions = results
      .map((r) => (r.body as Json).version)
      .sort((a, b) => a - b);
    expect(versions).toEqual([1, 2, 3, 4]);
  });
});
