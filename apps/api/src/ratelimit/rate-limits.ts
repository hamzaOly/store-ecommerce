import { SetMetadata } from '@nestjs/common';

export type Bucket =
  | 'staff_sign_in'
  | 'staff_step_up'
  | 'staff_invite'
  | 'social_sign_in'
  | 'code_verify'
  | 'checkout'
  | 'order_link'
  | 'cart_write'
  | 'finance_write'
  | 'sales_write'
  | 'supplier_write'
  | 'global';

export type Limit = {
  max: number;
  windowSeconds: number;
  failClosed: boolean;
  networkMax?: number;
};

export const RATE_LIMITS: Readonly<Record<Bucket, Limit>> = {
  staff_sign_in: { max: 20, windowSeconds: 15 * 60, failClosed: true },
  staff_step_up: { max: 10, windowSeconds: 15 * 60, failClosed: true },
  staff_invite: { max: 10, windowSeconds: 60 * 60, failClosed: true },
  social_sign_in: { max: 30, windowSeconds: 15 * 60, failClosed: true },
  code_verify: { max: 30, windowSeconds: 15 * 60, failClosed: true },
  checkout: { max: 10, windowSeconds: 60, failClosed: true, networkMax: 100 },
  order_link: { max: 30, windowSeconds: 60, failClosed: true, networkMax: 300 },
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
};

export const RATE_LIMIT_KEY = 'rate_limit';
export const KEY_PREFIX = 'store:rl:';
export const RATE_LIMIT_POLICIES = Symbol('RATE_LIMIT_POLICIES');
export const RATE_LIMIT_STORE = Symbol('RATE_LIMIT_STORE');

export type Hit = { count: number; ttlMs: number };

export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<Hit>;
}

export const RateLimit = (bucket: Exclude<Bucket, 'global'>) =>
  SetMetadata(RATE_LIMIT_KEY, bucket);
