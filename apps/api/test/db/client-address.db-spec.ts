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
import { setClientIpHeader } from '../../src/net/client-address.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const HEADER = 'x-store-client-ip';
const IP_A = '203.0.113.21';
const IP_B = '203.0.113.22';
const IP_C = '2001:db8::23';

describe('client address from the edge header (db)', () => {
  const migrator = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  let app: INestApplication<App>;
  let fingerprint: NetworkFingerprint;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const previousHeader = process.env.CLIENT_IP_HEADER;
  const signIn = (ip?: string) => {
    const req = request(app.getHttpServer())
      .post('/staff/auth/sign-in')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (ip !== undefined) {
      req.set(HEADER, ip);
    }
    return req.send(
      JSON.stringify({ login: 'nobody_ip', password: 'x', code: '000000' }),
    );
  };
  const count = async (type: string, address: string) =>
    Number(
      (
        await migrator.query<{ n: string }>(
          `SELECT count(*) AS n FROM app.security_events
            WHERE event_type = $1 AND network_fingerprint = $2
              AND subject_user_id IS NULL`,
          [type, fingerprint.of(address)],
        )
      ).rows[0].n,
    );
  const clean = () =>
    migrator.query(
      `DELETE FROM app.security_events
        WHERE event_type IN ('rate_limit.exceeded', 'staff.sign_in_failed')
          AND subject_user_id IS NULL AND network_fingerprint = ANY($1)`,
      [[IP_A, IP_B, IP_C, '127.0.0.1'].map((a) => fingerprint.of(a))],
    );

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    process.env.CLIENT_IP_HEADER = HEADER;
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
    fingerprint = moduleRef.get(NetworkFingerprint);
    await clean();
  });

  afterAll(async () => {
    await clean();
    await migrator.end();
    await app.close();
    setClientIpHeader(undefined);
    process.env.ALLOWED_ORIGINS = previousOrigins;
    if (previousHeader === undefined) {
      delete process.env.CLIENT_IP_HEADER;
    } else {
      process.env.CLIENT_IP_HEADER = previousHeader;
    }
  });

  it('gives each header address its own rate-limit bucket', async () => {
    for (let i = 0; i < 20; i += 1) {
      expect((await signIn(IP_A)).status).not.toBe(429);
    }
    const limited = await signIn(IP_A);
    expect(limited.status).toBe(429);
    expect((await signIn(IP_B)).status).not.toBe(429);
    expect((await signIn(IP_C)).status).not.toBe(429);
    expect((await signIn()).status).not.toBe(429);
  }, 30_000);

  it('records the header address in the security events', async () => {
    expect(await count('rate_limit.exceeded', IP_A)).toBe(1);
    expect(await count('staff.sign_in_failed', IP_A)).toBe(20);
    expect(await count('rate_limit.exceeded', IP_B)).toBe(0);
    expect(await count('staff.sign_in_failed', IP_B)).toBe(1);
    expect(await count('staff.sign_in_failed', IP_C)).toBe(1);
    expect(await count('staff.sign_in_failed', '127.0.0.1')).toBe(1);
    expect(await count('rate_limit.exceeded', '127.0.0.1')).toBe(0);
  });

  it('keeps the socket address for a bad header value', async () => {
    await signIn('1.1.1.1, 2.2.2.2');
    expect(await count('staff.sign_in_failed', '127.0.0.1')).toBe(2);
    expect(await count('staff.sign_in_failed', '1.1.1.1')).toBe(0);
  });
});
