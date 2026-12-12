import { createHash } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SecurityEventService } from '../audit/security-event.service.js';
import {
  KEY_PREFIX,
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
  type Bucket,
  type Hit,
  type Limit,
  type RateLimitStore,
} from './rate-limits.js';
import { clientAddress } from '../net/client-address.js';

export type Subject = { userId: string } | { token: string };

@Injectable()
export class ActorLimiter {
  private readonly logger = new Logger(ActorLimiter.name);

  constructor(
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
    @Inject(RATE_LIMIT_POLICIES)
    private readonly limits: Readonly<Record<Bucket, Limit>>,
    private readonly events: SecurityEventService,
  ) {}

  async consume(
    bucket: Bucket,
    subject: Subject,
    req: Request,
    res: Response,
  ): Promise<void> {
    const limit = this.limits[bucket];
    const id =
      'userId' in subject
        ? `u:${subject.userId}`
        : `t:${createHash('sha256').update(subject.token).digest('hex')}`;
    let hit: Hit;
    try {
      hit = await this.store.hit(
        `${KEY_PREFIX}${bucket}:${id}`,
        limit.windowSeconds * 1000,
      );
    } catch (err) {
      this.logger.warn(
        `rate limit store unavailable (${bucket}): ${(err as Error).message}`,
      );
      if (limit.failClosed) {
        throw new ServiceUnavailableException({ error: 'unavailable' });
      }
      return;
    }
    if (hit.count <= limit.max) {
      return;
    }
    if (hit.count === limit.max + 1) {
      await this.events.record({
        type: 'rate_limit.exceeded',
        severity: 'WARNING',
        network: clientAddress(req),
        reason: `${bucket}:actor`,
        userId: 'userId' in subject ? subject.userId : null,
      });
    }
    res.setHeader(
      'Retry-After',
      String(Math.max(1, Math.ceil(hit.ttlMs / 1000))),
    );
    throw new HttpException(
      { error: 'rate_limited' },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
