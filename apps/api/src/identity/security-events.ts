import { scrubDetails } from '../audit/mask.js';
import type { Prisma } from '../generated/prisma/client.js';

export type Severity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';

export type SecurityEventInput = {
  type: string;
  severity: Severity;
  correlationId: string;
  userId?: string | null;
  network?: Buffer | null;
  reason?: string;
};

export async function recordSecurityEvent(
  tx: Prisma.TransactionClient,
  event: SecurityEventInput,
): Promise<void> {
  const details = JSON.stringify(
    scrubDetails(event.reason === undefined ? {} : { reason: event.reason }),
  );
  const network =
    event.network === undefined || event.network === null
      ? null
      : new Uint8Array(event.network);
  await tx.$executeRaw`INSERT INTO app.security_events (event_type, severity, subject_user_id, network_fingerprint, correlation_id, details)
    VALUES (${event.type}, ${event.severity}::app.security_severity, ${event.userId ?? null}::uuid, ${network}, ${event.correlationId}::uuid, ${details}::jsonb)`;
}
