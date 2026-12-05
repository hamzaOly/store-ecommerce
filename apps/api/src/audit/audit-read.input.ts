import { invalid } from '../auth/body.js';
import { isUuid } from '../admin/catalog-admin.input.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WINDOW_DAYS = 366;
const TYPE = /^[a-z][a-z_]{0,63}$/;
const ACTION = /^[a-z][a-z_.]{0,63}$/;
const RESULTS = ['SUCCEEDED', 'DENIED', 'FAILED'] as const;
const SEVERITIES = ['INFO', 'WARNING', 'HIGH', 'CRITICAL'] as const;

export type Window = { from: string | null; to: string | null };
export type Paging = { limit: number; offset: number };

export type AuditQuery = Window &
  Paging & {
    entityType: string | null;
    action: string | null;
    actorId: string | null;
    entityId: string | null;
    result: (typeof RESULTS)[number] | null;
  };

export type SecurityQuery = Window &
  Paging & {
    eventType: string | null;
    severity: (typeof SEVERITIES)[number] | null;
    subjectUserId: string | null;
  };

function only(query: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(query).some((k) => !allowed.includes(k))) {
    throw invalid();
  }
}

function text(value: unknown, pattern: RegExp): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw invalid();
  }
  return value;
}

function uuid(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !isUuid(value)) {
    throw invalid();
  }
  return value;
}

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  if (value === undefined) {
    return null;
  }
  if (
    typeof value !== 'string' ||
    !(allowed as readonly string[]).includes(value)
  ) {
    throw invalid();
  }
  return value as T;
}

function whole(value: unknown, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'string' || !/^[0-9]{1,6}$/.test(value)) {
    throw invalid();
  }
  return Number(value);
}

function day(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !DAY.test(value)) {
    throw invalid();
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  ) {
    throw invalid();
  }
  return value;
}

function window(query: Record<string, unknown>): Window {
  const from = day(query.from);
  const to = day(query.to);
  if (from !== null && to !== null) {
    const span =
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000;
    if (span < 0 || span >= WINDOW_DAYS) {
      throw invalid();
    }
  }
  return { from, to };
}

function paging(query: Record<string, unknown>): Paging {
  const limit = whole(query.limit, 50);
  const offset = whole(query.offset, 0);
  if (limit < 1 || limit > 100) {
    throw invalid();
  }
  return { limit, offset };
}

export function parseAuditQuery(query: Record<string, unknown>): AuditQuery {
  only(query, [
    'from',
    'to',
    'entityType',
    'action',
    'actorId',
    'entityId',
    'result',
    'limit',
    'offset',
  ]);
  return {
    ...window(query),
    ...paging(query),
    entityType: text(query.entityType, TYPE),
    action: text(query.action, ACTION),
    actorId: uuid(query.actorId),
    entityId: uuid(query.entityId),
    result: pick(query.result, RESULTS),
  };
}

export function parseSecurityQuery(
  query: Record<string, unknown>,
): SecurityQuery {
  only(query, [
    'from',
    'to',
    'eventType',
    'severity',
    'subjectUserId',
    'limit',
    'offset',
  ]);
  return {
    ...window(query),
    ...paging(query),
    eventType: text(query.eventType, ACTION),
    severity: pick(query.severity, SEVERITIES),
    subjectUserId: uuid(query.subjectUserId),
  };
}

export type AuditExport = Omit<
  AuditQuery,
  'from' | 'to' | 'limit' | 'offset'
> & {
  from: string;
  to: string;
};

export function parseAuditExport(query: Record<string, unknown>): AuditExport {
  if ('limit' in query || 'offset' in query) {
    throw invalid();
  }
  const parsed = parseAuditQuery(query);
  if (parsed.from === null || parsed.to === null) {
    throw invalid();
  }
  const { limit: _limit, offset: _offset, ...rest } = parsed;
  return { ...rest, from: parsed.from, to: parsed.to };
}
