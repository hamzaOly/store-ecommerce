import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp, SECURITY_HEADERS } from '../src/configure-app.js';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';
import { RATE_LIMIT_STORE } from '../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from './support/memory-rate-limit.js';

async function start(ok: boolean): Promise<INestApplication<App>> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(RATE_LIMIT_STORE)
    .useValue(new MemoryRateLimitStore())
    .overrideProvider(PrismaService)
    .useValue({
      client: {
        $queryRaw: () =>
          ok ? Promise.resolve([]) : Promise.reject(new Error('db down')),
      },
    })
    .compile();
  const app = moduleFixture.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();
  return app as unknown as INestApplication<App>;
}

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  afterEach(async () => {
    await app.close();
  });

  it('/health (GET) reports ok when the database answers', async () => {
    app = await start(true);
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('/health (GET) returns 503 without detail when the database fails', async () => {
    app = await start(false);
    const res = await request(app.getHttpServer()).get('/health').expect(503);
    expect(JSON.stringify(res.body)).not.toContain('db down');
  });

  it('/ (GET) is not served', async () => {
    app = await start(true);
    await request(app.getHttpServer()).get('/').expect(404);
  });

  it('sends the security headers on success and error responses', async () => {
    app = await start(true);
    for (const path of ['/health', '/missing']) {
      const res = await request(app.getHttpServer()).get(path);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect({ path, name, value: res.headers[name.toLowerCase()] }).toEqual({
          path,
          name,
          value,
        });
      }
      expect(res.headers['x-powered-by']).toBeUndefined();
    }
  });
});
