import { createHash, randomBytes, randomInt } from 'node:crypto';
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
import { NetworkFingerprint } from '../../src/crypto/network.js';
import { PhoneIndex } from '../../src/crypto/phone.js';
import { IdTokenVerifier, parseJwks } from '../../src/identity/id-token.js';
import { FakeOtpSender } from '../../src/identity/otp-sender.js';
import {
  claimsFor,
  signToken,
  TEST_AUDIENCE,
  testKey,
} from '../support/test-tokens.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const COOKIE = '__Host-store_session';
const google = testKey('g1');

type Cookie = { name: string; value: string; attributes: string[] };

function cookies(res: request.Response): Map<string, Cookie> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const map = new Map<string, Cookie>();
  for (const line of raw ?? []) {
    const [pair, ...attributes] = line.split(';').map((p) => p.trim());
    const at = pair.indexOf('=');
    map.set(pair.slice(0, at), {
      name: pair.slice(0, at),
      value: pair.slice(at + 1),
      attributes,
    });
  }
  return map;
}

describe('customer sessions over HTTP (db)', () => {
  let app: INestApplication<App>;
  let migrator: pg.Client;
  let sink: FakeOtpSender;
  let phones: PhoneIndex;
  let sessions: SessionService;
  const indexes: Buffer[] = [];
  const fingerprints: Buffer[] = [];
  const subjects: string[] = [];
  const staffIds: string[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;

  const post = (path: string, body: object = {}, cookie?: string) => {
    const req = request(app.getHttpServer())
      .post(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path);
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req;
  };
  const newPhone = (): string => {
    const phone = `+96278${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
    indexes.push(phones.index(phone).index);
    return phone;
  };
  const codeFor = (phone: string) =>
    /([0-9]{6})/.exec(sink.lastTo(phone)?.text ?? '')?.[1] ?? '';

  const phoneSignIn = async (phone = newPhone(), cookie?: string) => {
    await post('/auth/otp/request', { phone, locale: 'en' }).expect(202);
    const res = await post(
      '/auth/otp/verify',
      { phone, code: codeFor(phone), locale: 'en' },
      cookie,
    ).expect(200);
    const token = cookies(res).get(COOKIE)?.value ?? '';
    return { phone, token, cookie: `${COOKIE}=${token}`, res };
  };
  const session = async (token: string) =>
    (
      await migrator.query<{
        id: string;
        user_id: string;
        auth_strength: string;
        lifetime: number;
        expires_at: Date;
        last_seen_at: Date | null;
        revoked: boolean;
      }>(
        `SELECT id, user_id, auth_strength, extract(epoch FROM expires_at - created_at)::int AS lifetime,
                expires_at, last_seen_at, revoked_at IS NOT NULL AS revoked
           FROM app.user_sessions WHERE token_hash = $1`,
        [createHash('sha256').update(token).digest()],
      )
    ).rows[0];
  const shift = (token: string, sql: string) =>
    migrator.query(
      `UPDATE app.user_sessions SET ${sql} WHERE token_hash = $1`,
      [createHash('sha256').update(token).digest()],
    );

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    migrator = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_migrator',
      password: readFileSync(
        '/run/secrets/pg_migrator_password',
        'utf8',
      ).trim(),
    });
    await migrator.connect();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .overrideProvider(IdTokenVerifier)
      .useValue(
        new IdTokenVerifier({
          audiences: TEST_AUDIENCE,
          keys: parseJwks(JSON.stringify({ GOOGLE: { keys: [google.jwk] } })),
        }),
      )
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest as unknown as INestApplication<App>;
    sink = moduleRef.get(FakeOtpSender);
    phones = moduleRef.get(PhoneIndex);
    sessions = moduleRef.get(SessionService);
    const networks = moduleRef.get(NetworkFingerprint);
    fingerprints.push(networks.of('127.0.0.1'), networks.of('::1'));
  });

  afterAll(async () => {
    const owners = await migrator.query<{ id: string }>(
      `SELECT user_id AS id FROM app.user_phones WHERE phone_blind_index = ANY($1)
       UNION SELECT user_id FROM app.external_identities WHERE subject = ANY($2)
       UNION SELECT user_id FROM app.otp_challenges WHERE phone_blind_index = ANY($1) AND user_id IS NOT NULL`,
      [indexes, subjects],
    );
    const ids = [...owners.rows.map((r) => r.id), ...staffIds];
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1) OR network_fingerprint = ANY($2)',
      [ids, fingerprints],
    );
    await migrator.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.otp_challenges WHERE phone_blind_index = ANY($1) OR user_id = ANY($2)',
      [indexes, ids],
    );
    await migrator.query(
      'DELETE FROM app.user_phones WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.external_identities WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [ids]);
    await migrator.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('signs in by phone with a __Host- cookie and stores only the token hash', async () => {
    const { token, cookie, res } = await phoneSignIn();
    expect(res.body).toEqual({ signedIn: true });
    const set = cookies(res).get(COOKIE);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(set?.attributes).toEqual(
      expect.arrayContaining(['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']),
    );
    expect(set?.attributes.some((a) => a.startsWith('Domain'))).toBe(false);
    const maxAge = Number(
      set?.attributes.find((a) => a.startsWith('Max-Age='))?.slice(8),
    );
    expect(Math.abs(maxAge - 30 * 24 * 3600)).toBeLessThan(5);
    const row = await session(token);
    expect(row).toMatchObject({
      auth_strength: 'PHONE_OTP',
      lifetime: 30 * 24 * 3600,
      revoked: false,
    });
    const stored = await migrator.query(
      'SELECT 1 FROM app.user_sessions WHERE position($1::bytea IN token_hash) > 0',
      [Buffer.from(token)],
    );
    expect(stored.rows).toHaveLength(0);
    await get('/auth/session', cookie).expect(200).expect({
      audience: 'CUSTOMER',
      authStrength: 'PHONE_OTP',
      phoneVerified: true,
    });
  });

  it('refuses missing, unknown, malformed and duplicated session cookies', async () => {
    const { token } = await phoneSignIn();
    await get('/auth/session').expect(401).expect({ error: 'not_signed_in' });
    await get(
      '/auth/session',
      `${COOKIE}=${randomBytes(32).toString('base64url')}`,
    ).expect(401);
    await get('/auth/session', `${COOKIE}=${token.slice(0, -1)}`).expect(401);
    await get('/auth/session', `${COOKIE}=${token}; ${COOKIE}=${token}`).expect(
      401,
    );
    await get('/auth/session', `__Host-store_staff=${token}`).expect(401);
  });

  it('ends a customer session after 30 days or 7 idle days', async () => {
    const absolute = await phoneSignIn();
    await shift(
      absolute.token,
      `created_at = created_at - interval '31 days', expires_at = expires_at - interval '30 days' - interval '1 second', last_seen_at = now() - interval '1 minute'`,
    );
    await get('/auth/session', absolute.cookie).expect(401);

    const idle = await phoneSignIn();
    await shift(
      idle.token,
      `created_at = created_at - interval '8 days', last_seen_at = now() - interval '7 days' - interval '1 minute'`,
    );
    await get('/auth/session', idle.cookie).expect(401);

    const fresh = await phoneSignIn();
    await shift(
      fresh.token,
      `created_at = created_at - interval '8 days', last_seen_at = now() - interval '6 days'`,
    );
    await get('/auth/session', fresh.cookie).expect(200);

    const unused = await phoneSignIn();
    await shift(
      unused.token,
      `created_at = created_at - interval '7 days' - interval '1 minute', expires_at = expires_at - interval '7 days' - interval '1 minute'`,
    );
    await get('/auth/session', unused.cookie).expect(401);
  });

  it('writes last_seen_at at most every 5 minutes', async () => {
    const { token, cookie } = await phoneSignIn();
    expect((await session(token)).last_seen_at).toBeNull();
    await get('/auth/session', cookie).expect(200);
    const first = (await session(token)).last_seen_at;
    expect(first).not.toBeNull();
    await get('/auth/session', cookie).expect(200);
    expect((await session(token)).last_seen_at).toEqual(first);
    await shift(
      token,
      `created_at = created_at - interval '10 minutes', last_seen_at = now() - interval '6 minutes'`,
    );
    const moved = (await session(token)).last_seen_at;
    await get('/auth/session', cookie).expect(200);
    expect((await session(token)).last_seen_at?.getTime()).toBeGreaterThan(
      moved?.getTime() ?? 0,
    );
  });

  it('signs out, clears the cookie and refuses the old token', async () => {
    const { token, cookie } = await phoneSignIn();
    const res = await post('/auth/sign-out', {}, cookie).expect(204);
    const cleared = cookies(res).get(COOKIE);
    expect(cleared?.value).toBe('');
    expect(
      cleared?.attributes.some((a) => a.startsWith('Expires=Thu, 01 Jan 1970')),
    ).toBe(true);
    expect((await session(token)).revoked).toBe(true);
    await get('/auth/session', cookie).expect(401);
    await post('/auth/sign-out', {}, cookie).expect(401);
  });

  it('refuses the session of a disabled customer', async () => {
    const { token, cookie } = await phoneSignIn();
    const { user_id } = await session(token);
    await migrator.query(
      `UPDATE app.users SET status = 'DISABLED' WHERE id = $1`,
      [user_id],
    );
    await get('/auth/session', cookie).expect(401);
    expect((await session(token)).revoked).toBe(true);
  });

  it('rotates the token at sign-in and revokes the presented one', async () => {
    const first = await phoneSignIn();
    await shift(first.token, `created_at = created_at - interval '2 minutes'`);
    await migrator.query(
      `UPDATE app.otp_challenges SET created_at = created_at - interval '2 minutes' WHERE phone_blind_index = $1`,
      [phones.index(first.phone).index],
    );
    const second = await phoneSignIn(first.phone, first.cookie);
    expect(second.token).not.toBe(first.token);
    expect((await session(first.token)).revoked).toBe(true);
    await get('/auth/session', first.cookie).expect(401);
    await get('/auth/session', second.cookie).expect(200);
  });

  it('signs in with Google through the nonce cookie, then verifies a phone with a rotated token', async () => {
    const nonceRes = await post('/auth/social/nonce').expect(200);
    const nonceCookie = cookies(nonceRes).get('__Host-store_nonce');
    expect(nonceCookie?.attributes).toEqual(
      expect.arrayContaining([
        'Path=/',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
        'Max-Age=600',
      ]),
    );
    const raw = nonceCookie?.value ?? '';
    expect(nonceRes.body.nonce).toBe(
      createHash('sha256').update(raw).digest('hex'),
    );
    const subject = `g-${randomBytes(6).toString('hex')}`;
    subjects.push(subject);
    const idToken = signToken(google, claimsFor('GOOGLE', subject, raw));
    const res = await post(
      '/auth/social/google',
      { idToken, locale: 'ar' },
      `__Host-store_nonce=${raw}`,
    ).expect(200);
    expect(cookies(res).get('__Host-store_nonce')?.value).toBe('');
    const token = cookies(res).get(COOKIE)?.value ?? '';
    const cookie = `${COOKIE}=${token}`;
    await get('/auth/session', cookie).expect(200).expect({
      audience: 'CUSTOMER',
      authStrength: 'SOCIAL',
      phoneVerified: false,
    });
    const before = await session(token);

    const phone = newPhone();
    await post('/auth/phone/request', { phone, locale: 'ar' }, cookie).expect(
      202,
    );
    const verified = await post(
      '/auth/phone/verify',
      { phone, code: codeFor(phone) },
      cookie,
    ).expect(200);
    const rotated = cookies(verified).get(COOKIE)?.value ?? '';
    expect(rotated).not.toBe(token);
    await get('/auth/session', cookie).expect(401);
    await get('/auth/session', `${COOKIE}=${rotated}`).expect(200).expect({
      audience: 'CUSTOMER',
      authStrength: 'SOCIAL_AND_PHONE_OTP',
      phoneVerified: true,
    });
    expect((await session(rotated)).expires_at).toEqual(before.expires_at);
  });

  it('refuses social sign-in without the nonce cookie or with another nonce', async () => {
    const subject = `g-${randomBytes(6).toString('hex')}`;
    subjects.push(subject);
    const idToken = signToken(
      google,
      claimsFor('GOOGLE', subject, 'attacker-nonce'),
    );
    await post('/auth/social/google', { idToken, locale: 'en' })
      .expect(401)
      .expect({ error: 'sign_in_failed' });
    const nonceRes = await post('/auth/social/nonce').expect(200);
    const raw = cookies(nonceRes).get('__Host-store_nonce')?.value ?? '';
    await post(
      '/auth/social/google',
      { idToken, locale: 'en' },
      `__Host-store_nonce=${raw}`,
    ).expect(401);
    await post(
      '/auth/social/facebook',
      { idToken, locale: 'en' },
      `__Host-store_nonce=${raw}`,
    ).expect(404);
    await post(
      '/auth/social/apple',
      { idToken, locale: 'en' },
      `__Host-store_nonce=${raw}`,
    ).expect(401);
    const { rows } = await migrator.query(
      'SELECT 1 FROM app.external_identities WHERE subject = $1',
      [subject],
    );
    expect(rows).toHaveLength(0);
  });

  it('refuses cross-site and non-JSON unsafe requests', async () => {
    const phone = newPhone();
    const body = JSON.stringify({ phone, locale: 'en' });
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(403);
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .set('Origin', 'https://evil.test')
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(403);
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'text/plain')
      .send(body)
      .expect(415);
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`phone=${encodeURIComponent(phone)}&locale=en`)
      .expect(415);
    expect(sink.lastTo(phone)).toBeUndefined();
  });

  it('maps errors to codes without detail and limits the body size', async () => {
    const phone = newPhone();
    await post('/auth/otp/request', { phone: '0791234567', locale: 'en' })
      .expect(400)
      .expect({ error: 'invalid_request' });
    await post('/auth/otp/request', {
      phone,
      locale: 'en',
      role: 'admin',
    }).expect(400);
    await post('/auth/otp/request', { phone, locale: 'en' }).expect(202);
    await post('/auth/otp/request', { phone, locale: 'en' })
      .expect(429)
      .expect({ error: 'try_later' });
    await post('/auth/otp/verify', { phone, code: '12345x', locale: 'en' })
      .expect(401)
      .expect({ error: 'invalid_code' });
    await post('/auth/otp/request', {
      phone: 'x'.repeat(20_000),
      locale: 'en',
    }).expect(413);
    const res = await get('/auth/session').expect(401);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it("lists and revokes only the customer's own sessions", async () => {
    const a1 = await phoneSignIn();
    const { user_id: a } = await session(a1.token);
    const a2 = await sessions.create({
      userId: a,
      audience: 'CUSTOMER',
      strength: 'PHONE_OTP',
      network: '127.0.0.1',
    });
    const b = await phoneSignIn();
    const listed = await get('/auth/sessions', a1.cookie).expect(200);
    expect(listed.body).toHaveLength(2);
    expect(
      listed.body.filter((s: { current: boolean }) => s.current),
    ).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toContain(a1.token);
    const bId = (await session(b.token)).id;
    await post(`/auth/sessions/${bId}/revoke`, {}, a1.cookie)
      .expect(404)
      .expect({ error: 'not_found' });
    await get('/auth/session', b.cookie).expect(200);
    await post('/auth/sessions/not-a-uuid/revoke', {}, a1.cookie).expect(404);
    const a2Id = (await session(a2.token)).id;
    await post(`/auth/sessions/${a2Id}/revoke`, {}, a1.cookie).expect(204);
    await get('/auth/session', `${COOKIE}=${a2.token}`).expect(401);
    await post(`/auth/sessions/${a2Id}/revoke`, {}, a1.cookie).expect(404);
  });

  it('applies staff lifetimes and never mixes audiences', async () => {
    const staff = await migrator.query<{ id: string }>(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const staffId = staff.rows[0].id;
    staffIds.push(staffId);
    await migrator.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [staffId, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: staffId,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    expect((await session(issued.token)).lifetime).toBe(8 * 3600);
    expect(await sessions.authenticate(issued.token, 'STAFF')).toMatchObject({
      userId: staffId,
      audience: 'STAFF',
    });
    expect(await sessions.authenticate(issued.token, 'CUSTOMER')).toBeNull();
    await get('/auth/session', `${COOKIE}=${issued.token}`).expect(401);
    await shift(
      issued.token,
      `created_at = created_at - interval '40 minutes', last_seen_at = now() - interval '29 minutes'`,
    );
    expect(await sessions.authenticate(issued.token, 'STAFF')).not.toBeNull();
    await shift(issued.token, `last_seen_at = now() - interval '31 minutes'`);
    expect(await sessions.authenticate(issued.token, 'STAFF')).toBeNull();
    const late = await sessions.create({
      userId: staffId,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    await shift(
      late.token,
      `created_at = created_at - interval '8 hours' - interval '1 second', expires_at = expires_at - interval '8 hours', last_seen_at = now() - interval '1 minute'`,
    );
    expect(await sessions.authenticate(late.token, 'STAFF')).toBeNull();
    const { user_id: customer } = await session((await phoneSignIn()).token);
    await expect(
      sessions.create({
        userId: customer,
        audience: 'STAFF',
        strength: 'PASSWORD_AND_TOTP',
        network: '127.0.0.1',
      }),
    ).rejects.toMatchObject({
      meta: { driverAdapterError: { cause: { originalCode: '42501' } } },
    });
    const wrongKind = { token: randomBytes(32).toString('base64url') };
    await migrator.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now(), now() + interval '1 hour')`,
      [customer, createHash('sha256').update(wrongKind.token).digest()],
    );
    expect(await sessions.authenticate(wrongKind.token, 'STAFF')).toBeNull();
    expect(await sessions.authenticate(wrongKind.token, 'CUSTOMER')).toBeNull();
    await get('/auth/session', `${COOKIE}=${wrongKind.token}`).expect(401);
  });

  it('records session events without token data', async () => {
    const { rows } = await migrator.query<{
      event_type: string;
      details: object;
    }>(
      `SELECT event_type, details FROM app.security_events WHERE event_type LIKE 'session.%' AND event_type NOT IN ('session.network_changed', 'session.limit_revoked') AND network_fingerprint = ANY($1)`,
      [fingerprints],
    );
    const types = new Set(rows.map((r) => r.event_type));
    expect(types).toEqual(
      new Set(['session.created', 'session.rotated', 'session.revoked']),
    );
    expect(rows.every((r) => JSON.stringify(r.details) === '{}')).toBe(true);
  });
});
