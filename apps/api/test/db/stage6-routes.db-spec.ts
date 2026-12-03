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

const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';
const REF = 'KW-7F3K-9Q2M';
const ID = '00000000-0000-4000-8000-000000000000';

const POSTS: { path: string; staff: boolean }[] = [
  { path: '/checkout', staff: false },
  { path: `/orders/${REF}/chat-link-opened`, staff: false },
  { path: `/staff/finance/orders/${REF}/message-receipt`, staff: true },
  { path: `/staff/finance/orders/${REF}/sales-link-opened`, staff: true },
  { path: `/staff/suppliers/orders/${REF}/checks`, staff: true },
  { path: `/staff/suppliers/orders/${REF}/purchase-orders`, staff: true },
  { path: `/staff/suppliers/orders/${REF}/versions`, staff: true },
  { path: `/staff/suppliers/purchase-orders/${ID}/confirmations`, staff: true },
  { path: `/staff/suppliers/purchase-orders/${ID}/failures`, staff: true },
  { path: `/staff/suppliers/purchase-orders/${ID}/status`, staff: true },
  { path: '/staff/config/order-policy', staff: true },
  { path: '/staff/config/payment-policy', staff: true },
];

const GETS: { path: string; staff: boolean }[] = [
  { path: '/orders', staff: false },
  { path: `/orders/${REF}`, staff: false },
  { path: '/staff/finance/orders', staff: true },
  { path: `/staff/finance/orders/${REF}`, staff: true },
  { path: `/staff/finance/orders/${REF}/sales-message`, staff: true },
  { path: '/staff/sales/orders', staff: true },
  { path: `/staff/sales/orders/${REF}`, staff: true },
  { path: '/staff/suppliers/orders', staff: true },
  { path: `/staff/suppliers/orders/${REF}`, staff: true },
  { path: '/staff/config/order-policy', staff: true },
  { path: '/staff/config/payment-policy', staff: true },
];

describe('Stage 6 routes: sign-in, origin and content type (db)', () => {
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
  let customer = '';
  let staff = '';
  let staffId = '';
  let roleId = '';

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await db.connect();
    const user = async (kind: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO app.users (kind, locale, updated_at) VALUES ($1::app.user_kind, 'en', now()) RETURNING id`,
          [kind],
        )
      ).rows[0].id;
    const customerId = await user('CUSTOMER');
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
      [customerId, createHash('sha256').update(token).digest()],
    );
    customer = `${CUSTOMER}=${token}`;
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
    staffId = await user('STAFF');
    roleId = (
      await db.query<{ id: string }>(
        `INSERT INTO app.roles (code, family) VALUES ($1, 'SALES') RETURNING id`,
        [`s6_${t}`],
      )
    ).rows[0].id;
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [staffId, randomBytes(40)],
    );
    const issued = await moduleRef.get(SessionService).create({
      userId: staffId,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    staff = `${STAFF}=${issued.token}`;
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    await db.query('DELETE FROM app.user_sessions WHERE user_id = $1', [
      staffId,
    ]);
    await db.query('DELETE FROM app.staff_credentials WHERE user_id = $1', [
      staffId,
    ]);
    await db.query('DELETE FROM app.roles WHERE id = $1', [roleId]);
    await app.close();
    await db.end();
  });

  const cookieFor = (staffRoute: boolean) => (staffRoute ? staff : customer);
  const wrongCookie = (staffRoute: boolean) => (staffRoute ? customer : staff);

  it.each(GETS)(
    'refuses a visitor and the wrong kind of session on GET $path',
    async ({ path, staff: isStaff }) => {
      await request(app.getHttpServer()).get(path).expect(401);
      await request(app.getHttpServer())
        .get(path)
        .set('Cookie', wrongCookie(isStaff))
        .expect(401);
    },
  );

  it.each(POSTS)(
    'guards POST $path against visitors, other origins and other content types',
    async ({ path, staff: isStaff }) => {
      const send = (origin: string | null, type: string, cookie?: string) => {
        const req = request(app.getHttpServer())
          .post(path)
          .set('Content-Type', type);
        if (origin !== null) {
          req.set('Origin', origin);
        }
        if (cookie !== undefined) {
          req.set('Cookie', cookie);
        }
        return req.send(type === 'application/json' ? '{}' : 'x');
      };
      const good = cookieFor(isStaff);
      expect((await send(ORIGIN, 'application/json')).status).toBe(401);
      expect(
        (await send(ORIGIN, 'application/json', wrongCookie(isStaff))).status,
      ).toBe(401);
      expect((await send(null, 'application/json', good)).status).toBe(403);
      expect(
        (await send('https://evil.test', 'application/json', good)).status,
      ).toBe(403);
      expect((await send(ORIGIN, 'text/plain', good)).status).toBe(415);
      expect(
        (await send(ORIGIN, 'application/x-www-form-urlencoded', good)).status,
      ).toBe(415);
    },
  );

  it('sends the security headers and no caching on a new route', async () => {
    const res = await request(app.getHttpServer())
      .get('/orders')
      .set('Cookie', customer);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('answers not found, never an error page, to hostile references and ids', async () => {
    for (const bad of [
      "KW-7F3K-9Q2M'--",
      'KW-7F3K-9Q2M%00',
      '..%2F..%2Fetc',
      'KW-7F3K-9Q2M%0d%0a',
      '%27%20OR%201%3D1',
    ]) {
      const res = await request(app.getHttpServer())
        .get(`/orders/${bad}`)
        .set('Cookie', customer);
      expect([404, 400]).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toMatch(
        /prisma|select |syntax|stack/i,
      );
    }
  });
});
