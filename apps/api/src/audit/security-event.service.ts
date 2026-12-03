import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { NetworkFingerprint } from '../crypto/network.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  recordSecurityEvent,
  type Severity,
} from '../identity/security-events.js';

export type DetachedEvent = {
  type: string;
  severity: Severity;
  network: string | null;
  reason: string;
  userId?: string | null;
};

@Injectable()
export class SecurityEventService {
  private readonly logger = new Logger(SecurityEventService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly networks: NetworkFingerprint,
  ) {}

  async record(event: DetachedEvent): Promise<void> {
    try {
      await runAsActor(this.prisma.client, event.userId ?? null, (tx) =>
        recordSecurityEvent(tx, {
          type: event.type,
          severity: event.severity,
          correlationId: randomUUID(),
          userId: event.userId ?? null,
          network:
            event.network === null ? null : this.networks.of(event.network),
          reason: event.reason,
        }),
      );
    } catch (err) {
      this.logger.warn(
        `security event not recorded (${event.type}): ${(err as Error).message}`,
      );
    }
  }
}
