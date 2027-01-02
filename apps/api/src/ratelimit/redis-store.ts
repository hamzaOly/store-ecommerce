import { readFileSync } from 'node:fs';
import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { createClient } from '@redis/client';
import type { Hit, RateLimitStore } from './rate-limits.js';

const HIT = `
local n = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {n, ttl}`;

export type RedisSettings = {
  host: string;
  port: number;
  username: string;
  password: string;
  timeoutMs: number;
};

export function redisSettings(
  env: NodeJS.ProcessEnv = process.env,
): RedisSettings {
  return {
    host: env.REDIS_HOST ?? 'redis',
    port: Number(env.REDIS_PORT ?? 6379),
    username: 'store_app',
    password: readFileSync(
      env.REDIS_APP_PASSWORD_FILE ?? '/run/secrets/redis_app_password',
      'utf8',
    ).trim(),
    timeoutMs: 1000,
  };
}

export class RedisRateLimitStore
  implements RateLimitStore, OnApplicationShutdown
{
  private readonly logger = new Logger(RedisRateLimitStore.name);
  private readonly client;
  private readonly ready: Promise<unknown>;

  constructor(private readonly settings: RedisSettings) {
    this.client = createClient({
      socket: {
        host: settings.host,
        port: settings.port,
        connectTimeout: settings.timeoutMs,
        reconnectStrategy: (retries: number) =>
          Math.min(100 * 2 ** retries, 5000),
      },
      username: settings.username,
      password: settings.password,
      disableOfflineQueue: true,
    });
    this.client.on('error', (err: Error) => {
      this.logger.warn(`redis: ${err.message}`);
    });
    this.ready = this.client.connect().catch(() => undefined);
  }

  async hit(key: string, windowMs: number): Promise<Hit> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('redis timeout')),
        this.settings.timeoutMs,
      );
    });
    try {
      const reply = await Promise.race([
        this.ready.then(() =>
          this.client.eval(HIT, {
            keys: [key],
            arguments: [String(windowMs)],
          }),
        ),
        timeout,
      ]);
      if (!Array.isArray(reply) || reply.length !== 2) {
        throw new Error('redis reply');
      }
      return { count: Number(reply[0]), ttlMs: Number(reply[1]) };
    } finally {
      clearTimeout(timer);
    }
  }

  onApplicationShutdown(): void {
    if (this.client.isOpen) {
      this.client.destroy();
    }
  }
}
