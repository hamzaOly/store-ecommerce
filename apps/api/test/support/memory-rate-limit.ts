import {
  RATE_LIMITS,
  type Hit,
  type RateLimitStore,
} from '../../src/ratelimit/rate-limits.js';

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly counters = new Map<
    string,
    { count: number; until: number }
  >();

  hit(key: string, windowMs: number): Promise<Hit> {
    const now = Date.now();
    const current = this.counters.get(key);
    const entry =
      current === undefined || current.until <= now
        ? { count: 0, until: now + windowMs }
        : current;
    entry.count += 1;
    this.counters.set(key, entry);
    return Promise.resolve({ count: entry.count, ttlMs: entry.until - now });
  }
}

export const RELAXED_LIMITS = Object.fromEntries(
  Object.entries(RATE_LIMITS).map(([bucket, limit]) => [
    bucket,
    { ...limit, max: 1_000_000, networkMax: 1_000_000 },
  ]),
) as typeof RATE_LIMITS;
