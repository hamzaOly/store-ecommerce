import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS = [
  'orders:read_unpaid',
  'orders:read_paid',
  'orders:read_fulfilment',
  'customers:read_phone_unpaid',
  'customers:read_phone_paid',
  'customers:read_location_unpaid',
  'customers:read_location_paid',
  'payments:verify',
  'refunds:request',
  'refunds:approve',
  'refunds:approve_large',
  'refunds:execute',
  'stock:move',
  'suppliers:operate',
  'fulfilment:update',
  'catalog:edit',
  'prices:edit',
  'costs:read',
  'costs:edit',
  'config:edit',
  'staff:manage',
  'audit:read_all',
  'audit:read_finance',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const STEP_UP_PERMISSIONS: ReadonlySet<Permission> = new Set([
  'payments:verify',
  'refunds:approve',
  'refunds:approve_large',
  'refunds:execute',
  'prices:edit',
  'costs:edit',
  'config:edit',
  'staff:manage',
]);

export const AUTHZ_KEY = 'authz';

export type AuthzRule = { mode: 'all' | 'any'; permissions: Permission[] };

export const Requires = (...permissions: Permission[]) =>
  SetMetadata(AUTHZ_KEY, { mode: 'all', permissions } satisfies AuthzRule);

export const RequiresAny = (...permissions: Permission[]) =>
  SetMetadata(AUTHZ_KEY, { mode: 'any', permissions } satisfies AuthzRule);
