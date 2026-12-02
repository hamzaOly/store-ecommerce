import { fields, invalid, text, type Body } from '../auth/body.js';
import { isUuid } from './catalog-admin.input.js';

const WAREHOUSE_CODE = /^[A-Z0-9][A-Z0-9-]{1,31}$/;
const LOCATION_CODE = /^[A-Z0-9][A-Z0-9-]{0,31}$/;
const PHONE = /^\+[1-9][0-9]{6,14}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type OperationalStatus = 'ACTIVE' | 'INACTIVE';

function present(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function name(body: Body, key: string): string {
  const value = text(body, key, 200);
  if (value.trim() === '') {
    throw invalid();
  }
  return value;
}

function nullableText(
  body: Body,
  key: string,
  pattern: RegExp | null,
  max: number,
): string | null {
  const value = body[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw invalid();
  }
  if (pattern !== null && !pattern.test(value)) {
    throw invalid();
  }
  return value;
}

function coordinate(body: Body, key: string, limit: number): number | null {
  const value = body[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalid();
  }
  if (value < -limit || value > limit) {
    throw invalid();
  }
  return value;
}

function status(body: Body): OperationalStatus {
  const value = body.status;
  if (value !== 'ACTIVE' && value !== 'INACTIVE') {
    throw invalid();
  }
  return value;
}

export type WarehouseFields = {
  nameAr?: string;
  nameEn?: string;
  addressText?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
};

const OPTIONAL = [
  'addressText',
  'latitude',
  'longitude',
  'contactPhone',
  'contactEmail',
] as const;

function optional(body: Body, into: WarehouseFields): void {
  if (present(body, 'addressText')) {
    into.addressText = nullableText(body, 'addressText', null, 500);
  }
  if (present(body, 'latitude')) {
    into.latitude = coordinate(body, 'latitude', 90);
  }
  if (present(body, 'longitude')) {
    into.longitude = coordinate(body, 'longitude', 180);
  }
  if (present(body, 'contactPhone')) {
    into.contactPhone = nullableText(body, 'contactPhone', PHONE, 16);
  }
  if (present(body, 'contactEmail')) {
    into.contactEmail = nullableText(body, 'contactEmail', EMAIL, 254);
  }
  if (
    (into.latitude === undefined) !== (into.longitude === undefined) ||
    (into.latitude === null) !== (into.longitude === null)
  ) {
    throw invalid();
  }
}

export type WarehouseCreate = WarehouseFields & {
  code: string;
  nameAr: string;
  nameEn: string;
};

export function parseWarehouseCreate(input: unknown): WarehouseCreate {
  const body = fields(input, ['code', 'nameAr', 'nameEn', ...OPTIONAL]);
  const code = text(body, 'code', 32);
  if (!WAREHOUSE_CODE.test(code)) {
    throw invalid();
  }
  const made: WarehouseCreate = {
    code,
    nameAr: name(body, 'nameAr'),
    nameEn: name(body, 'nameEn'),
  };
  optional(body, made);
  return made;
}

export type WarehousePatch = WarehouseFields & {
  expectedVersion: number;
  status?: OperationalStatus;
};

export function parseWarehousePatch(input: unknown): WarehousePatch {
  const body = fields(input, [
    'expectedVersion',
    'nameAr',
    'nameEn',
    'status',
    ...OPTIONAL,
  ]);
  const version = body.expectedVersion;
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw invalid();
  }
  const patch: WarehousePatch = { expectedVersion: version as number };
  if (present(body, 'nameAr')) {
    patch.nameAr = name(body, 'nameAr');
  }
  if (present(body, 'nameEn')) {
    patch.nameEn = name(body, 'nameEn');
  }
  if (present(body, 'status')) {
    patch.status = status(body);
  }
  optional(body, patch);
  if (Object.keys(patch).length === 1) {
    throw invalid();
  }
  return patch;
}

export function parseLocationCreate(input: unknown): { code: string } {
  const body = fields(input, ['code']);
  const code = text(body, 'code', 32);
  if (!LOCATION_CODE.test(code)) {
    throw invalid();
  }
  return { code };
}

export function parseLocationStatus(input: unknown): {
  status: OperationalStatus;
} {
  const body = fields(input, ['status']);
  return { status: status(body) };
}

export function parseGrantCreate(input: unknown): { userId: string } {
  const body = fields(input, ['userId']);
  if (!isUuid(body.userId)) {
    throw invalid();
  }
  return { userId: body.userId };
}
