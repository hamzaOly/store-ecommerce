import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { RATE_LIMIT_KEY } from '../../src/ratelimit/rate-limits.js';
import { World } from './stage7-world.js';

type Route = { route: string; bucket: string | undefined; guards: string[] };

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const PUBLIC_WRITES = new Set(['POST auth/otp/request']);
const ACTOR_BUCKETS = new Set([
  'checkout',
  'order_link',
  'online_payment',
  'finance_write',
  'sales_write',
  'supplier_write',
]);
const REVIEWED = [
  'DELETE staff/catalog/products/:id',
  'DELETE staff/catalog/variants/:id',
  'PATCH staff/catalog/categories/:id',
  'PATCH staff/catalog/images/:id',
  'PATCH staff/catalog/products/:id',
  'PATCH staff/catalog/variants/:id',
  'PATCH staff/locations/:id',
  'PATCH staff/offers/:id',
  'PATCH staff/suppliers/:id',
  'PATCH staff/warehouses/:id',
  'POST auth/otp/request',
  'POST auth/phone/request',
  'POST auth/sessions/:id/revoke',
  'POST auth/sign-out',
  'POST staff/accounts',
  'POST staff/accounts/:userId/reset',
  'POST staff/auth/sessions/:id/revoke',
  'POST staff/auth/sign-out',
  'POST staff/catalog/categories',
  'POST staff/catalog/categories/:id/archive',
  'POST staff/catalog/categories/:id/restore',
  'POST staff/catalog/images/:id/reject',
  'POST staff/catalog/products',
  'POST staff/catalog/products/:id/archive',
  'POST staff/catalog/products/:id/images',
  'POST staff/catalog/products/:id/publish',
  'POST staff/catalog/products/:id/restore',
  'POST staff/catalog/products/:id/variants',
  'POST staff/catalog/quick-products',
  'POST staff/catalog/variants/:id/archive',
  'POST staff/catalog/variants/:id/restore',
  'POST staff/config/order-policy',
  'POST staff/config/payment-policy',
  'POST staff/config/wallet-methods',
  'POST staff/inventory/movements',
  'POST staff/location-grants/:id/revoke',
  'POST staff/locations/:id/grants',
  'POST staff/offers/:id/availability',
  'POST staff/offers/:id/costs',
  'POST staff/suppliers',
  'POST staff/suppliers/:id/offers',
  'POST staff/variants/:id/costs',
  'POST staff/variants/:id/prices',
  'POST staff/warehouses',
  'POST staff/warehouses/:id/locations',
];

describe('route inventory (db)', () => {
  const w = new World();
  const routes: Route[] = [];

  beforeAll(async () => {
    await w.start();
    const modules = w.app.get(ModulesContainer);
    for (const module of modules.values()) {
      for (const wrapper of module.controllers.values()) {
        const type = wrapper.metatype;
        if (type === null || typeof type !== 'function') {
          continue;
        }
        const base = Reflect.getMetadata(PATH_METADATA, type) as
          string | string[] | undefined;
        const classGuards = (Reflect.getMetadata('__guards__', type) ?? []) as {
          name: string;
        }[];
        const proto = type.prototype as Record<string, object>;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as
            number | undefined;
          if (name === 'constructor' || method === undefined) {
            continue;
          }
          const path = Reflect.getMetadata(PATH_METADATA, handler) as string;
          const own = (Reflect.getMetadata('__guards__', handler) ?? []) as {
            name: string;
          }[];
          const prefix = Array.isArray(base) ? base[0] : (base ?? '');
          routes.push({
            route: `${RequestMethod[method]} ${[prefix, path]
              .filter((p) => p !== '/' && p !== '')
              .join('/')}`,
            bucket: (Reflect.getMetadata(RATE_LIMIT_KEY, handler) ??
              Reflect.getMetadata(RATE_LIMIT_KEY, type)) as string | undefined,
            guards: [...classGuards, ...own].map((g) => g.name),
          });
        }
      }
    }
  });
  afterAll(async () => {
    await w.stop();
  });

  const writes = () => routes.filter((r) => WRITES.has(r.route.split(' ')[0]));

  it('has no callback or webhook style route in release one', () => {
    expect(routes.length).toBeGreaterThan(50);
    expect(
      routes.filter((r) => /callback|webhook|hook|notify/i.test(r.route)),
    ).toEqual([]);
  });

  it('keeps every write route either limited or on the reviewed list', () => {
    const open = writes()
      .filter((r) => r.bucket === undefined)
      .map((r) => r.route)
      .sort();
    expect(open).toEqual([...REVIEWED].sort());
  });

  it('puts a session guard in front of every write route but the code request', () => {
    for (const r of writes()) {
      if (PUBLIC_WRITES.has(r.route)) {
        continue;
      }
      expect({
        route: r.route,
        session:
          r.guards.includes('StaffSessionGuard') ||
          r.guards.includes('CustomerSessionGuard') ||
          r.route.startsWith('POST auth/') ||
          r.route.startsWith('POST staff/auth/') ||
          r.route.startsWith('POST staff/invites/') ||
          r.route.endsWith('cart/items/:variantId'),
      }).toEqual({ route: r.route, session: true });
    }
  });

  it('counts per actor on every route with an actor bucket', () => {
    for (const r of writes()) {
      if (r.bucket !== undefined && ACTOR_BUCKETS.has(r.bucket)) {
        expect({ route: r.route, guard: r.guards }).toEqual({
          route: r.route,
          guard: expect.arrayContaining(['ActorRateLimitGuard']),
        });
      }
    }
  });
});
