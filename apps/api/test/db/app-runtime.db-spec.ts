import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import {
  InvalidActorError,
  runAsActor,
} from '../../src/database/actor-context.js';
import {
  createPrismaClient,
  databaseOptions,
} from '../../src/database/prisma.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const A = '0196f1d2-7c3a-7b2e-8a4f-1c2d3e4f5a6b';
const B = '0196f1d2-7c3a-7b2e-8a4f-1c2d3e4f5a6c';

class Rollback extends Error {}

async function actorSetting(
  db: Pick<PrismaClient, '$queryRaw'>,
): Promise<string | null> {
  const rows = await db.$queryRaw<{ actor: string | null }[]>`
    SELECT nullif(current_setting('app.actor_id', true), '') AS actor`;
  return rows[0].actor;
}

describe('application database access as store_app (db)', () => {
  let single: PrismaClient;
  let pair: PrismaClient;

  beforeAll(() => {
    single = createPrismaClient({ ...databaseOptions(), max: 1 });
    pair = createPrismaClient({ ...databaseOptions(), max: 2 });
  });

  afterAll(async () => {
    await single.$disconnect();
    await pair.$disconnect();
  });

  it('connects as store_app with search_path app', async () => {
    const rows = await single.$queryRaw<
      { current: string; session: string; path: string }[]
    >`SELECT current_user AS current, session_user AS session, current_setting('search_path') AS path`;
    expect(rows[0]).toEqual({
      current: 'store_app',
      session: 'store_app',
      path: 'app',
    });
  });

  it('scopes the actor to its transaction on a reused connection', async () => {
    expect(await actorSetting(single)).toBeNull();
    const inside = await runAsActor(single, A, (tx) => actorSetting(tx));
    expect(inside).toBe(A);
    expect(await actorSetting(single)).toBeNull();
    expect(await runAsActor(single, null, (tx) => actorSetting(tx))).toBeNull();
    expect(await runAsActor(single, B, (tx) => actorSetting(tx))).toBe(B);
    expect(await actorSetting(single)).toBeNull();
  });

  it('clears the actor after a failed transaction', async () => {
    await expect(
      runAsActor(single, A, async (tx) => {
        expect(await actorSetting(tx)).toBe(A);
        throw new Rollback('stop');
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(await actorSetting(single)).toBeNull();
  });

  it('refuses an invalid actor', async () => {
    await expect(
      runAsActor(single, `${A}' OR '1'='1`, () => Promise.resolve()),
    ).rejects.toBeInstanceOf(InvalidActorError);
    expect(await actorSetting(single)).toBeNull();
  });

  it('keeps concurrent actors apart', async () => {
    const seen = await Promise.all(
      [A, B].map((actor) =>
        runAsActor(pair, actor, async (tx) => {
          await tx.$executeRaw`SELECT pg_sleep(0.2)`;
          return actorSetting(tx);
        }),
      ),
    );
    expect(seen).toEqual([A, B]);
  });

  it.each([
    "'); DROP TABLE app.users; --",
    "x' OR '1'='1",
    'a\\"b; SELECT pg_sleep(5)',
    '$1 $$ \\x00 -- /* */',
  ])('stores %j as data through Prisma and tagged raw SQL', async (payload) => {
    await expect(
      runAsActor(single, null, async (tx) => {
        const user = await tx.user.create({
          data: { kind: 'CUSTOMER', locale: 'en', contactName: payload },
        });
        const exact = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.users WHERE contact_name = ${payload}`;
        expect(exact).toEqual([{ id: user.id }]);
        const loose = await tx.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM app.users WHERE contact_name = ${"x' OR '1'='1"} AND id = ${user.id}::uuid`;
        expect(Number(loose[0].n)).toBe(payload === "x' OR '1'='1" ? 1 : 0);
        throw new Rollback('keep the database clean');
      }),
    ).rejects.toBeInstanceOf(Rollback);
    const tables = await single.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'app' AND tablename = 'users'`;
    expect(Number(tables[0].n)).toBe(1);
  });
});

describe('health endpoint with the real database (db)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('/health (GET) reports ok', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });
});
