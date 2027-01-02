import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthController } from '../auth/auth.controller.js';
import type {
  DetachedEvent,
  SecurityEventService,
} from '../audit/security-event.service.js';
import type { NetworkFingerprint } from '../crypto/network.js';
import { HealthController } from '../health/health.controller.js';
import { ProcurementController } from '../procurement/procurement.controller.js';
import { CartController } from '../cart/cart.controller.js';
import { CheckoutController } from '../orders/checkout.controller.js';
import { FinanceInboxController } from '../orders/finance-inbox.controller.js';
import { MyOrdersController } from '../orders/my-orders.controller.js';
import { SalesQueueController } from '../orders/sales-queue.controller.js';
import { ClaimsController } from '../payments/claims.controller.js';
import { MismatchesController } from '../payments/mismatches.controller.js';
import { VerificationsController } from '../payments/verifications.controller.js';
import { StaffOrdersController } from '../staff/staff-orders.controller.js';
import { StaffController } from '../staff/staff.controller.js';
import { ActorLimiter } from './actor-limiter.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import {
  RATE_LIMIT_KEY,
  RATE_LIMITS,
  type Bucket,
  type Hit,
  type RateLimitStore,
} from './rate-limits.js';

const EXPECTED: Record<string, Bucket> = {
  'POST staff/auth/sign-in': 'staff_sign_in',
  'POST staff/auth/step-up': 'staff_step_up',
  'POST staff/invites/start': 'staff_invite',
  'POST staff/invites/complete': 'staff_invite',
  'POST auth/social/nonce': 'social_sign_in',
  'POST auth/social/:provider': 'social_sign_in',
  'POST auth/otp/verify': 'code_verify',
  'POST auth/phone/verify': 'code_verify',
  'POST checkout': 'checkout',
  'PUT cart/items/:variantId': 'cart_write',
  'DELETE cart/items/:variantId': 'cart_write',
  'POST staff/suppliers/orders/:reference/checks': 'supplier_write',
  'POST staff/suppliers/orders/:reference/purchase-orders': 'supplier_write',
  'POST staff/suppliers/orders/:reference/versions': 'supplier_write',
  'POST staff/suppliers/purchase-orders/:id/confirmations': 'supplier_write',
  'POST staff/suppliers/purchase-orders/:id/failures': 'supplier_write',
  'POST staff/suppliers/purchase-orders/:id/status': 'supplier_write',
  'POST orders/:reference/chat-link-opened': 'order_link',
  'POST staff/finance/orders/:reference/message-receipt': 'finance_write',
  'POST staff/finance/orders/:reference/sales-link-opened': 'sales_write',
  'POST staff/finance/orders/:reference/instructions-sent': 'finance_write',
  'POST staff/finance/orders/:reference/claims': 'finance_write',
  'POST staff/finance/orders/:reference/verifications': 'finance_write',
  'POST staff/finance/orders/:reference/underpayment-notice': 'finance_write',
  'POST staff/finance/orders/:reference/cancel': 'finance_write',
};

function buckets(): Map<string, Bucket> {
  const map = new Map<string, Bucket>();
  for (const controller of [
    AuthController,
    StaffController,
    StaffOrdersController,
    HealthController,
    CheckoutController,
    MyOrdersController,
    FinanceInboxController,
    SalesQueueController,
    ClaimsController,
    VerificationsController,
    MismatchesController,
    CartController,
    ProcurementController,
  ]) {
    const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
    const proto = controller.prototype as unknown as Record<string, object>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      const path = Reflect.getMetadata(PATH_METADATA, handler) as
        string | undefined;
      if (name === 'constructor' || path === undefined) {
        continue;
      }
      const method =
        RequestMethod[
          Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod
        ];
      const bucket =
        (Reflect.getMetadata(RATE_LIMIT_KEY, handler) as Bucket | undefined) ??
        'global';
      map.set(
        `${method} ${[base, path].filter((p) => p !== '/' && p !== '').join('/')}`,
        bucket,
      );
    }
  }
  return map;
}

describe('rate limit buckets', () => {
  it('matches the owner decision for every route', () => {
    const map = buckets();
    expect(map.size).toBeGreaterThan(20);
    for (const [route, bucket] of map) {
      expect({ route, bucket }).toEqual({
        route,
        bucket: EXPECTED[route] ?? 'global',
      });
    }
    for (const route of Object.keys(EXPECTED)) {
      expect(map.has(route)).toBe(true);
    }
  });

  it('holds the decided values', () => {
    expect(RATE_LIMITS).toEqual({
      staff_sign_in: { max: 20, windowSeconds: 900, failClosed: true },
      staff_step_up: { max: 10, windowSeconds: 900, failClosed: true },
      staff_invite: { max: 10, windowSeconds: 3600, failClosed: true },
      social_sign_in: { max: 30, windowSeconds: 900, failClosed: true },
      code_verify: { max: 30, windowSeconds: 900, failClosed: true },
      checkout: {
        max: 10,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 100,
      },
      order_link: {
        max: 30,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 300,
      },
      online_payment: {
        max: 10,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 100,
      },
      cart_write: {
        max: 60,
        windowSeconds: 60,
        failClosed: false,
        networkMax: 600,
      },
      finance_write: {
        max: 30,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 300,
      },
      sales_write: {
        max: 30,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 300,
      },
      supplier_write: {
        max: 30,
        windowSeconds: 60,
        failClosed: true,
        networkMax: 300,
      },
      global: { max: 300, windowSeconds: 60, failClosed: false },
    });
  });
});

describe('RateLimitGuard', () => {
  let recorded: DetachedEvent[] = [];
  beforeEach(() => {
    recorded = [];
  });
  const fingerprint = {
    of: (a: string) => Buffer.from(`fp:${a}`),
  } as unknown as NetworkFingerprint;
  const setup = (bucket: Bucket | undefined, store: RateLimitStore) => {
    const headers = new Map<string, string>();
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ socket: { remoteAddress: '10.0.0.1' } }),
        getResponse: () => ({
          setHeader: (k: string, v: string) => headers.set(k, v),
        }),
      }),
    } as unknown as ExecutionContext;
    const guard = new RateLimitGuard(
      { getAllAndOverride: () => bucket } as unknown as Reflector,
      fingerprint,
      store,
      RATE_LIMITS,
      {
        record: (e: DetachedEvent) => {
          recorded.push(e);
          return Promise.resolve();
        },
      } as unknown as SecurityEventService,
    );
    return { run: () => guard.canActivate(context), headers };
  };
  const fixed = (hit: Hit) => {
    const keys: string[] = [];
    const windows: number[] = [];
    return {
      keys,
      windows,
      hit: (key: string, windowMs: number) => {
        keys.push(key);
        windows.push(windowMs);
        return Promise.resolve(hit);
      },
    };
  };
  const down: RateLimitStore = {
    hit: () => Promise.reject(new Error('down')),
  };

  it('allows up to the limit and keys by bucket and network', async () => {
    const store = fixed({ count: 20, ttlMs: 1000 });
    await expect(setup('staff_sign_in', store).run()).resolves.toBe(true);
    expect(store.keys).toEqual([
      `store:rl:staff_sign_in:${Buffer.from('fp:10.0.0.1').toString('hex')}`,
    ]);
    expect(store.windows).toEqual([900_000]);
    expect(recorded).toEqual([]);
  });

  it('refuses over the limit with Retry-After', async () => {
    const { run, headers } = setup(
      'staff_sign_in',
      fixed({ count: 21, ttlMs: 1500 }),
    );
    await expect(run()).rejects.toMatchObject({
      status: 429,
      response: { error: 'rate_limited' },
    });
    expect(headers.get('Retry-After')).toBe('2');
    expect(recorded).toEqual([
      {
        type: 'rate_limit.exceeded',
        severity: 'WARNING',
        network: '10.0.0.1',
        reason: 'staff_sign_in',
      },
    ]);
    await expect(
      setup('staff_sign_in', fixed({ count: 22, ttlMs: 1500 })).run(),
    ).rejects.toMatchObject({ status: 429 });
    expect(recorded).toHaveLength(1);
  });

  it('uses the global bucket when a route has none', async () => {
    const store = fixed({ count: 300, ttlMs: 1 });
    await expect(setup(undefined, store).run()).resolves.toBe(true);
    expect(store.keys[0]).toMatch(/^store:rl:global:/);
    expect(store.windows).toEqual([60_000]);
    await expect(
      setup(undefined, fixed({ count: 301, ttlMs: 1 })).run(),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('fails closed for sign-in buckets and open for the global bucket', async () => {
    for (const bucket of [
      'staff_sign_in',
      'staff_step_up',
      'staff_invite',
      'social_sign_in',
      'code_verify',
      'checkout',
      'order_link',
      'finance_write',
      'sales_write',
      'supplier_write',
    ] as const) {
      await expect(setup(bucket, down).run()).rejects.toMatchObject({
        status: 503,
        response: { error: 'unavailable' },
      });
    }
    await expect(setup(undefined, down).run()).resolves.toBe(true);
  });
});

describe('ActorLimiter', () => {
  const req = { socket: { remoteAddress: '10.0.0.9' } } as never;
  const make = (hit: Hit | Error) => {
    const keys: string[] = [];
    const events: DetachedEvent[] = [];
    const headers = new Map<string, string>();
    const limiter = new ActorLimiter(
      {
        hit: (key: string) => {
          keys.push(key);
          return hit instanceof Error
            ? Promise.reject(hit)
            : Promise.resolve(hit);
        },
      },
      RATE_LIMITS,
      {
        record: (e: DetachedEvent) => {
          events.push(e);
          return Promise.resolve();
        },
      } as unknown as SecurityEventService,
    );
    const res = {
      setHeader: (k: string, v: string) => headers.set(k, v),
    } as never;
    return { limiter, keys, events, headers, res };
  };

  it('keys by bucket and user and allows up to the limit', async () => {
    const t = make({ count: 10, ttlMs: 1000 });
    await t.limiter.consume('checkout', { userId: 'u1' }, req, t.res);
    expect(t.keys).toEqual(['store:rl:checkout:u:u1']);
    expect(t.events).toEqual([]);
  });

  it('hashes an anonymous token and never keeps it', async () => {
    const t = make({ count: 1, ttlMs: 1000 });
    await t.limiter.consume(
      'cart_write',
      { token: 'secret-token' },
      req,
      t.res,
    );
    expect(t.keys[0]).toMatch(/^store:rl:cart_write:t:[0-9a-f]{64}$/);
    expect(t.keys[0]).not.toContain('secret-token');
  });

  it('refuses over the limit once per window with the user', async () => {
    const t = make({ count: 11, ttlMs: 2500 });
    await expect(
      t.limiter.consume('checkout', { userId: 'u1' }, req, t.res),
    ).rejects.toMatchObject({
      status: 429,
      response: { error: 'rate_limited' },
    });
    expect(t.headers.get('Retry-After')).toBe('3');
    expect(t.events).toEqual([
      {
        type: 'rate_limit.exceeded',
        severity: 'WARNING',
        network: '10.0.0.9',
        reason: 'checkout:actor',
        userId: 'u1',
      },
    ]);
    const more = make({ count: 12, ttlMs: 2500 });
    await expect(
      more.limiter.consume('checkout', { userId: 'u1' }, req, more.res),
    ).rejects.toMatchObject({ status: 429 });
    expect(more.events).toEqual([]);
  });

  it('fails closed for money buckets and open for the cart', async () => {
    const t = make(new Error('down'));
    await expect(
      t.limiter.consume('finance_write', { userId: 'u1' }, req, t.res),
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      t.limiter.consume('cart_write', { userId: 'u1' }, req, t.res),
    ).resolves.toBeUndefined();
  });
});
