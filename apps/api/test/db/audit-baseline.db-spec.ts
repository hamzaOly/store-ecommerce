import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { NetworkFingerprint } from '../../src/crypto/network.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const NEW_TYPES = [
  'auth.token_rejected',
  'rate_limit.exceeded',
  'authz.denied',
];

type EventRow = {
  event_type: string;
  severity: string;
  subject_user_id: string | null;
  network: boolean;
  correlation_id: string | null;
  details: Record<string, unknown>;
};

describe('audit baseline for denials and rejections (db)', () => {
  const migrator = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  let app: INestApplication<App>;
  let loopback: Buffer;
  let staffId: string;
  const staffToken = randomBytes(32).toString('base64url');
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const post = (path: string, body: object, cookie?: string) => {
    const req = request(app.getHttpServer())
      .post(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const events = async (type: string) =>
    (
      await migrator.query<EventRow>(
        `SELECT event_type, severity::text, subject_user_id,
                network_fingerprint = $2 AS network, correlation_id, details
           FROM app.security_events
          WHERE event_type = $1 AND (network_fingerprint = $2 OR subject_user_id = $3)
          ORDER BY occurred_at, id`,
        [type, loopback, staffId],
      )
    ).rows;
  const clean = () =>
    migrator.query(
      `DELETE FROM app.security_events
        WHERE (event_type = ANY($1) AND (network_fingerprint = $2 OR subject_user_id = $3))
           OR (event_type = 'staff.sign_in_failed' AND subject_user_id IS NULL AND network_fingerprint = $2)`,
      [NEW_TYPES, loopback, staffId],
    );

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await migrator.connect();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest;
    loopback = moduleRef.get(NetworkFingerprint).of('127.0.0.1');
    staffId = (
      await migrator.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      )
    ).rows[0].id;
    await migrator.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now(), now() + interval '1 hour')`,
      [staffId, createHash('sha256').update(staffToken).digest()],
    );
    await clean();
  });

  afterAll(async () => {
    await clean();
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = $1',
      [staffId],
    );
    await migrator.query('DELETE FROM app.user_sessions WHERE user_id = $1', [
      staffId,
    ]);
    await migrator.query('DELETE FROM app.users WHERE id = $1', [staffId]);
    await migrator.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('records a rejected social token without the token', async () => {
    const idToken = `${randomBytes(24).toString('base64url')}.secret-part.x`;
    await post('/auth/social/google', { idToken, locale: 'en' }).expect(401);
    const nonce = await post('/auth/social/nonce', {}).expect(200);
    const cookie = (
      nonce.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    await post('/auth/social/google', { idToken, locale: 'en' }, cookie).expect(
      401,
    );
    const rows = await events('auth.token_rejected');
    expect(rows).toHaveLength(2);
    expect(rows[0].details).toEqual({ reason: 'google: nonce is missing' });
    expect(String(rows[1].details.reason)).toMatch(/^google: /);
    for (const row of rows) {
      expect(row).toMatchObject({
        severity: 'WARNING',
        subject_user_id: null,
        network: true,
      });
      expect(row.correlation_id).not.toBeNull();
      expect(JSON.stringify(row.details)).not.toContain('secret-part');
      expect(JSON.stringify(row.details)).not.toContain(idToken.slice(0, 20));
    }
  });

  it('records the first request over a limit once per window', async () => {
    for (let i = 0; i < 22; i += 1) {
      await post('/staff/auth/sign-in', {
        login: 'nobody_audit',
        password: 'pw-must-not-appear',
        code: '000000',
      });
    }
    const rows = await events('rate_limit.exceeded');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      severity: 'WARNING',
      subject_user_id: null,
      network: true,
      details: { reason: 'staff_sign_in' },
    });
    expect(rows[0].correlation_id).not.toBeNull();
  });

  it('records a staff permission denial with the actor', async () => {
    await request(app.getHttpServer())
      .get(`/staff/orders/${randomUUID()}`)
      .set('Cookie', `__Host-store_staff=${staffToken}`)
      .expect(403);
    const rows = await events('authz.denied');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      severity: 'WARNING',
      subject_user_id: staffId,
      network: true,
      details: { reason: 'permission' },
    });
    expect(rows[0].correlation_id).not.toBeNull();
  });
});
