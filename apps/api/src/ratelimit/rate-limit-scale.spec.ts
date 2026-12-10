import { describe, expect, it } from 'vitest';
import {
  RATE_LIMITS,
  rateLimitScale,
  scaledRateLimits,
} from './rate-limits.js';

describe('rate limit scale', () => {
  it('is 1 when unset or empty', () => {
    expect(rateLimitScale({})).toBe(1);
    expect(rateLimitScale({ DEV_RATE_LIMIT_SCALE: '' })).toBe(1);
  });

  it('accepts a whole number outside production', () => {
    expect(
      rateLimitScale({ DEV_RATE_LIMIT_SCALE: '10', NODE_ENV: 'development' }),
    ).toBe(10);
  });

  it('refuses to run in production', () => {
    expect(() =>
      rateLimitScale({ DEV_RATE_LIMIT_SCALE: '10', NODE_ENV: 'production' }),
    ).toThrow(
      'DEV_RATE_LIMIT_SCALE is set while NODE_ENV=production; remove DEV_RATE_LIMIT_SCALE',
    );
  });

  it('refuses bad values', () => {
    for (const value of ['abc', '0', '1', '101', '1.5', '-5', '1e1']) {
      expect(() =>
        rateLimitScale({ DEV_RATE_LIMIT_SCALE: value, NODE_ENV: 'test' }),
      ).toThrow('must be a whole number from 2 to 100');
    }
  });

  it('returns the same table at scale 1', () => {
    expect(scaledRateLimits(1)).toBe(RATE_LIMITS);
  });

  it('multiplies traffic buckets and leaves sign-in buckets alone', () => {
    const scaled = scaledRateLimits(10);
    expect(scaled.checkout).toEqual({
      ...RATE_LIMITS.checkout,
      max: 100,
      networkMax: 1000,
    });
    expect(scaled.global.max).toBe(3000);
    expect(scaled.cart_write.networkMax).toBe(6000);
    for (const bucket of [
      'staff_sign_in',
      'staff_step_up',
      'staff_invite',
      'social_sign_in',
      'code_verify',
    ] as const) {
      expect(scaled[bucket]).toEqual(RATE_LIMITS[bucket]);
    }
  });

  it('keeps every window and failure mode', () => {
    const scaled = scaledRateLimits(10);
    for (const key of Object.keys(
      RATE_LIMITS,
    ) as (keyof typeof RATE_LIMITS)[]) {
      expect(scaled[key].windowSeconds).toBe(RATE_LIMITS[key].windowSeconds);
      expect(scaled[key].failClosed).toBe(RATE_LIMITS[key].failClosed);
    }
  });
});
