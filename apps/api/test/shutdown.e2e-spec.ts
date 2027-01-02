import { Agent, get } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { RedisRateLimitStore } from '../src/ratelimit/redis-store.js';
import { RATE_LIMIT_STORE } from '../src/ratelimit/rate-limits.js';
import { enableShutdown } from '../src/shutdown/enable-shutdown.js';
import { DRAIN_LIMIT_MS } from '../src/shutdown/http-drain.service.js';

type Reply = { status: number; body: string };

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('shutdown (e2e)', () => {
  let app: NestExpressApplication;
  let port: number;
  let events: string[];
  let query: () => Promise<unknown>;
  const sockets: Socket[] = [];
  const agents: Agent[] = [];

  beforeEach(async () => {
    events = [];
    query = () => Promise.resolve([]);
    const prisma = Object.assign(
      Object.create(PrismaService.prototype) as object,
      {
        client: {
          $queryRaw: () => query(),
          $disconnect: () => {
            events.push('database closed');
            return Promise.resolve();
          },
        },
      },
    );
    const store = Object.assign(
      Object.create(RedisRateLimitStore.prototype) as object,
      {
        client: {
          isOpen: true,
          destroy: () => {
            events.push('redis closed');
          },
        },
        hit: () => Promise.resolve({ count: 1, ttlMs: 1000 }),
      },
    );
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(store)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    for (const agent of agents.splice(0)) {
      agent.destroy();
    }
    await app.close();
  });

  function health(): Promise<Reply> {
    const agent = new Agent({ keepAlive: true });
    agents.push(agent);
    return new Promise((resolve, reject) => {
      get({ host: '127.0.0.1', port, path: '/health', agent }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (part: string) => {
          body += part;
        });
        res.on('end', () => {
          events.push('response received');
          resolve({ status: res.statusCode ?? 0, body });
        });
      }).on('error', reject);
    });
  }

  async function closing(): Promise<void> {
    await vi.waitFor(() => {
      expect(app.getHttpServer().listening).toBe(false);
    });
    await new Promise((done) => setTimeout(done, 50));
  }

  async function openRequest(): Promise<{
    reply: Promise<Reply>;
    answer: () => void;
  }> {
    const started = deferred();
    const gate = deferred();
    query = async () => {
      started.resolve();
      await gate.promise;
      events.push('query done');
      return [];
    };
    const reply = health();
    await started.promise;
    return { reply, answer: gate.resolve };
  }

  it('finishes an open request before it closes the database and Redis', async () => {
    const { reply, answer } = await openRequest();
    const closed = app.close();
    await closing();
    expect(events).toEqual([]);
    answer();
    await expect(reply).resolves.toEqual({
      status: 200,
      body: '{"status":"ok"}',
    });
    await closed;
    expect(events.slice(0, 2)).toEqual(['query done', 'response received']);
    expect(events.slice(2).sort()).toEqual(['database closed', 'redis closed']);
  });

  it('does not wait for a kept connection after its answer', async () => {
    const { reply, answer } = await openRequest();
    const closed = app.close();
    await closing();
    answer();
    await reply;
    const from = Date.now();
    await closed;
    expect(Date.now() - from).toBeLessThan(1500);
  });

  it('cuts connections that never finish when the limit passes', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    socket.on('error', () => undefined);
    await new Promise<void>((done) => socket.once('connect', () => done()));
    socket.write('GET /health HTTP/1.1\r\nHost: x\r\n');
    await new Promise((done) => setTimeout(done, 100));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let done = false;
      const closed = app.close().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(DRAIN_LIMIT_MS - 1);
      expect(done).toBe(false);
      expect(warn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await closed;
    } finally {
      vi.useRealTimers();
    }
    expect(events.sort()).toEqual(['database closed', 'redis closed']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('exits with 0 on SIGTERM, after the open request and the database', async () => {
    const exited = deferred();
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      events.push(`exit ${String(code)}`);
      exited.resolve();
      return undefined as never;
    });
    enableShutdown(app);
    const { reply, answer } = await openRequest();
    process.emit('SIGTERM', 'SIGTERM');
    await closing();
    expect(events).toEqual([]);
    answer();
    expect((await reply).status).toBe(200);
    await exited.promise;
    expect(events).toContain('database closed');
    expect(events.at(-1)).toBe('exit 0');
  });
});
