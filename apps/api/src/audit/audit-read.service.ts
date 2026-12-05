import { HttpException, Injectable } from '@nestjs/common';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { FINANCE_AUDIT_EVENTS } from './audit-events.js';
import { csvCell } from '../reports/reports.input.js';
import { recordAudit } from './audit-trail.js';
import type {
  AuditExport,
  AuditQuery,
  SecurityQuery,
} from './audit-read.input.js';

const ZONE = 'Asia/Kuwait';
const CSV_LIMIT = 10_000;

type Page<T> = { items: T[]; limit: number; offset: number; hasMore: boolean };

type AuditRow = {
  id: string;
  occurred_at: Date;
  actor_kind: string;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  result: string;
  correlation_id: string;
  details: unknown;
};

type EventRow = {
  id: string;
  occurred_at: Date;
  event_type: string;
  severity: string;
  subject_user_id: string | null;
  network: boolean;
  correlation_id: string;
  details: unknown;
};

function page<T, R>(
  rows: R[],
  limit: number,
  offset: number,
  shape: (row: R) => T,
): Page<T> {
  return {
    items: rows.slice(0, limit).map(shape),
    limit,
    offset,
    hasMore: rows.length > limit,
  };
}

@Injectable()
export class AuditReadService {
  constructor(private readonly prisma: PrismaService) {}

  logs(actor: string, all: boolean, q: AuditQuery) {
    const types = FINANCE_AUDIT_EVENTS.map((e) => e.entityType);
    const actions = FINANCE_AUDIT_EVENTS.map((e) => e.action);
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<AuditRow[]>`
        SELECT id, occurred_at, actor_kind::text AS actor_kind, actor_id, entity_type, entity_id,
               action, result::text AS result, correlation_id, details
          FROM app.audit_logs
         WHERE (${all}::boolean OR (entity_type, action) IN (SELECT t, a FROM unnest(${types}::text[], ${actions}::text[]) AS f(t, a)))
           AND (${q.from}::date IS NULL OR occurred_at >= (${q.from}::date)::timestamp AT TIME ZONE ${ZONE}::text)
           AND (${q.to}::date IS NULL OR occurred_at < ((${q.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text))
           AND (${q.entityType}::text IS NULL OR entity_type = ${q.entityType}::text)
           AND (${q.action}::text IS NULL OR action = ${q.action}::text)
           AND (${q.actorId}::uuid IS NULL OR actor_id = ${q.actorId}::uuid)
           AND (${q.entityId}::uuid IS NULL OR entity_id = ${q.entityId}::uuid)
           AND (${q.result}::text IS NULL OR result::text = ${q.result}::text)
         ORDER BY occurred_at DESC, id DESC
         LIMIT ${q.limit + 1} OFFSET ${q.offset}`;
      return page(rows, q.limit, q.offset, (r) => ({
        id: r.id,
        occurredAt: r.occurred_at.toISOString(),
        actorKind: r.actor_kind,
        actorId: r.actor_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        action: r.action,
        result: r.result,
        correlationId: r.correlation_id,
        details: r.details,
      }));
    });
  }

  events(actor: string, q: SecurityQuery) {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<EventRow[]>`
        SELECT id, occurred_at, event_type, severity::text AS severity, subject_user_id,
               (network_fingerprint IS NOT NULL) AS network, correlation_id, details
          FROM app.security_events
         WHERE (${q.from}::date IS NULL OR occurred_at >= (${q.from}::date)::timestamp AT TIME ZONE ${ZONE}::text)
           AND (${q.to}::date IS NULL OR occurred_at < ((${q.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text))
           AND (${q.eventType}::text IS NULL OR event_type = ${q.eventType}::text)
           AND (${q.severity}::text IS NULL OR severity::text = ${q.severity}::text)
           AND (${q.subjectUserId}::uuid IS NULL OR subject_user_id = ${q.subjectUserId}::uuid)
         ORDER BY occurred_at DESC, id DESC
         LIMIT ${q.limit + 1} OFFSET ${q.offset}`;
      return page(rows, q.limit, q.offset, (r) => ({
        id: r.id,
        occurredAt: r.occurred_at.toISOString(),
        eventType: r.event_type,
        severity: r.severity,
        subjectUserId: r.subject_user_id,
        networkRecorded: r.network,
        correlationId: r.correlation_id,
        details: r.details,
      }));
    });
  }

  csv(actor: string, q: AuditExport): Promise<string> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<AuditRow[]>`
        SELECT id, occurred_at, actor_kind::text AS actor_kind, actor_id, entity_type, entity_id,
               action, result::text AS result, correlation_id, details
          FROM app.audit_logs
         WHERE occurred_at >= (${q.from}::date)::timestamp AT TIME ZONE ${ZONE}::text
           AND occurred_at < ((${q.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text)
           AND (${q.entityType}::text IS NULL OR entity_type = ${q.entityType}::text)
           AND (${q.action}::text IS NULL OR action = ${q.action}::text)
           AND (${q.actorId}::uuid IS NULL OR actor_id = ${q.actorId}::uuid)
           AND (${q.entityId}::uuid IS NULL OR entity_id = ${q.entityId}::uuid)
           AND (${q.result}::text IS NULL OR result::text = ${q.result}::text)
         ORDER BY occurred_at, id
         LIMIT ${CSV_LIMIT + 1}`;
      if (rows.length > CSV_LIMIT) {
        throw new HttpException({ error: 'range_too_large' }, 422);
      }
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'report',
        entityId: actor,
        action: 'report.export',
        details: {
          report: 'audit_logs',
          from: q.from,
          to: q.to,
          rows: rows.length,
        },
      });
      const lines = [
        'id,occurred_at,actor_kind,actor_id,entity_type,entity_id,action,result,correlation_id,details',
      ];
      for (const r of rows) {
        lines.push(
          [
            r.id,
            r.occurred_at.toISOString(),
            r.actor_kind,
            r.actor_id ?? '',
            csvCell(r.entity_type),
            r.entity_id,
            csvCell(r.action),
            r.result,
            r.correlation_id,
            csvCell(JSON.stringify(r.details)),
          ].join(','),
        );
      }
      return `${lines.join('\n')}\n`;
    });
  }
}
