import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffOrdersController } from '../staff/staff-orders.controller.js';
import { StaffController } from '../staff/staff.controller.js';
import type {
  DetachedEvent,
  SecurityEventService,
} from '../audit/security-event.service.js';
import type { AuthzService } from './authz.service.js';
import { PermissionGuard } from './permission.guard.js';
import { AUTHZ_KEY, type Permission } from './permissions.js';

const OPEN_ROUTES = new Set([
  'auth/sign-in',
  'auth/step-up',
  'auth/session',
  'auth/sign-out',
  'auth/sessions',
  'auth/sessions/:id/revoke',
  'invites/start',
  'invites/complete',
  'me/permissions',
]);

function routes(controller: abstract new (...args: never[]) => unknown) {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor')
    .map((name) => {
      const handler = proto[name] as object;
      return {
        name,
        path: Reflect.getMetadata(PATH_METADATA, handler) as string | undefined,
        rule: Reflect.getMetadata(AUTHZ_KEY, handler) as unknown,
        guards: (Reflect.getMetadata(GUARDS_METADATA, handler) ??
          []) as unknown[],
      };
    })
    .filter((r) => r.path !== undefined);
}

describe('staff route permissions', () => {
  it('declares permissions and the guard on every staff route that is not open', () => {
    const checked = [StaffController, StaffOrdersController].flatMap(routes);
    expect(checked.length).toBeGreaterThan(10);
    for (const route of checked) {
      if (OPEN_ROUTES.has(route.path ?? '')) {
        expect(route.rule).toBeUndefined();
        continue;
      }
      expect({ path: route.path, rule: route.rule !== undefined }).toEqual({
        path: route.path,
        rule: true,
      });
      expect(route.guards).toContain(PermissionGuard);
    }
  });
});

describe('PermissionGuard', () => {
  let recorded: DetachedEvent[] = [];
  beforeEach(() => {
    recorded = [];
  });
  const context = (rule: unknown, req: object) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => req }),
    }) as unknown as ExecutionContext;
  const guard = (rule: unknown, held: Permission[]) =>
    new PermissionGuard(
      { getAllAndOverride: () => rule } as unknown as Reflector,
      {
        permissionsFor: () => Promise.resolve(new Set(held)),
      } as unknown as AuthzService,
      {
        record: (e: DetachedEvent) => {
          recorded.push(e);
          return Promise.resolve();
        },
      } as unknown as SecurityEventService,
    );
  const staff = (mfaFresh = true) => ({
    principal: { userId: 'u', audience: 'STAFF', mfaFresh },
    socket: { remoteAddress: '10.0.0.9' },
  });

  it('denies a route without a rule and a non-staff principal', async () => {
    await expect(
      guard(undefined, ['orders:read_paid']).canActivate(
        context(undefined, staff()),
      ),
    ).rejects.toThrow('Forbidden');
    const rule = { mode: 'all', permissions: ['orders:read_paid'] };
    await expect(
      guard(rule, ['orders:read_paid']).canActivate(
        context(rule, {
          principal: { userId: 'u', audience: 'CUSTOMER', mfaFresh: true },
          socket: { remoteAddress: '10.0.0.9' },
        }),
      ),
    ).rejects.toThrow('Forbidden');
    expect(recorded.map((e) => e.reason)).toEqual([
      'no_rule_or_not_staff',
      'no_rule_or_not_staff',
    ]);
    expect(recorded[0]).toMatchObject({
      type: 'authz.denied',
      severity: 'WARNING',
      userId: 'u',
      network: '10.0.0.9',
    });
  });

  it('applies all and any rules', async () => {
    const all = {
      mode: 'all',
      permissions: ['orders:read_paid', 'costs:read'],
    };
    await expect(
      guard(all, ['orders:read_paid']).canActivate(context(all, staff())),
    ).rejects.toThrow('Forbidden');
    await expect(
      guard(all, ['orders:read_paid', 'costs:read']).canActivate(
        context(all, staff()),
      ),
    ).resolves.toBe(true);
    const any = {
      mode: 'any',
      permissions: ['orders:read_paid', 'orders:read_unpaid'],
    };
    const req = staff();
    await expect(
      guard(any, ['orders:read_unpaid']).canActivate(context(any, req)),
    ).resolves.toBe(true);
    expect(
      (req as unknown as { permissions: Set<string> }).permissions,
    ).toEqual(new Set(['orders:read_unpaid']));
    await expect(
      guard(any, ['stock:move']).canActivate(context(any, staff())),
    ).rejects.toThrow('Forbidden');
    expect(recorded.map((e) => e.reason)).toEqual(['permission', 'permission']);
  });

  it('requires a fresh step-up for the protected permissions', async () => {
    const rule = { mode: 'all', permissions: ['staff:manage'] };
    await expect(
      guard(rule, ['staff:manage']).canActivate(context(rule, staff(false))),
    ).rejects.toMatchObject({
      response: { error: 'step_up_required' },
    });
    expect(recorded.map((e) => e.reason)).toEqual(['step_up_required']);
    await expect(
      guard(rule, ['staff:manage']).canActivate(context(rule, staff(true))),
    ).resolves.toBe(true);
    const read = { mode: 'all', permissions: ['orders:read_paid'] };
    await expect(
      guard(read, ['orders:read_paid']).canActivate(
        context(read, staff(false)),
      ),
    ).resolves.toBe(true);
    expect(recorded).toHaveLength(1);
  });
});
