import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createClient } from '@redis/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { NetworkFingerprint } from '../../src/crypto/network.js';
import {
  RedisRateLimitStore,
  redisSettings,
} from '../../src/ratelimit/redis-store.js';

const ORIGIN = 'https://store.test';

describe('rate limits in Redis (db)', () => {
  const settings = redisSettings();
  const admin = createClient({
    socket: { host: settings.host, port: settings.port },
    username: settings.username,
    password: settings.password,
  });
  let store: RedisRateLimitStore;
  let app: INestApplication<App>;
  let network: string;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const keys = (bucket: string) => `store:rl:${bucket}:${network}`;
  const tag = `store:test:${Date.now()}:${Math.random()}`;

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await admin.connect();
    store = new RedisRateLimitStore(settings);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest;
    network = moduleRef.get(NetworkFingerprint).of('127.0.0.1').toString('hex');
    await admin.del([keys('staff_sign_in'), keys('code_verify')]);
  });

  afterAll(async () => {
    await admin.del([
      keys('staff_sign_in'),
      keys('code_verify'),
      `${tag}:a`,
      `${tag}:b`,
    ]);
    store.onApplicationShutdown();
    await app.close();
    admin.destroy();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('counts within a window and expires the counter', async () => {
    expect(await store.hit(`${tag}:a`, 60_000)).toMatchObject({ count: 1 });
    const second = await store.hit(`${tag}:a`, 60_000);
    expect(second.count).toBe(2);
    expect(second.ttlMs).toBeGreaterThan(55_000);
    expect(second.ttlMs).toBeLessThanOrEqual(60_000);
    await store.hit(`${tag}:b`, 150);
    await new Promise((r) => setTimeout(r, 300));
    expect(await store.hit(`${tag}:b`, 150)).toMatchObject({ count: 1 });
  });

  it('refuses a wrong password', async () => {
    const wrong = new RedisRateLimitStore({
      ...settings,
      password: createHash('sha256').update(tag).digest('hex'),
      timeoutMs: 500,
    });
    await expect(wrong.hit(`${tag}:a`, 1000)).rejects.toThrow();
    wrong.onApplicationShutdown();
  });

  it('cannot run administrative commands', async () => {
    await expect(
      admin.sendCommand(['CONFIG', 'GET', 'maxmemory']),
    ).rejects.toThrow(/permission/i);
    await expect(admin.sendCommand(['FLUSHALL'])).rejects.toThrow(
      /permission/i,
    );
  });

  it('limits staff sign-in per network address over HTTP', async () => {
    const send = () =>
      request(app.getHttpServer())
        .post('/staff/auth/sign-in')
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send(
          JSON.stringify({ login: 'nobody_rl', password: 'x', code: '000000' }),
        );
    for (let i = 0; i < 20; i += 1) {
      const res = await send();
      expect(res.status).not.toBe(429);
    }
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({ error: 'rate_limited' });
    const retry = Number(limited.headers['retry-after']);
    expect(retry).toBeGreaterThan(800);
    expect(retry).toBeLessThanOrEqual(900);
  }, 30_000);

  it('shares the verification bucket between OTP and phone verification', async () => {
    const send = (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ phone: '+962790000000', code: '000000' }));
    for (let i = 0; i < 15; i += 1) {
      expect((await send('/auth/otp/verify')).status).not.toBe(429);
      expect((await send('/auth/phone/verify')).status).not.toBe(429);
    }
    expect((await send('/auth/otp/verify')).status).toBe(429);
    expect((await send('/auth/phone/verify')).status).toBe(429);
  }, 30_000);
});
