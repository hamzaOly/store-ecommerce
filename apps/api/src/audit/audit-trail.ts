import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { scrubDetails } from './mask.js';

export type AuditEntry = {
  actorId: string;
  entityType: string;
  entityId: string;
  action: string;
  details?: Record<string, unknown>;
};

export async function recordAudit(
  tx: Prisma.TransactionClient,
  entry: AuditEntry,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO app.audit_logs
      (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
    VALUES
      ('USER'::app.actor_kind, ${entry.actorId}::uuid, ${entry.entityType},
       ${entry.entityId}::uuid, ${entry.action}, 'SUCCEEDED'::app.audit_result,
       ${randomUUID()}::uuid, ${JSON.stringify(scrubDetails(entry.details ?? {}))}::jsonb)`;
}
