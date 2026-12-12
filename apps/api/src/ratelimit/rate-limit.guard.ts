import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { SecurityEventService } from '../audit/security-event.service.js';
import { NetworkFingerprint } from '../crypto/network.js';
import {
  KEY_PREFIX,
  RATE_LIMIT_KEY,
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
  type Bucket,
  type Hit,
  type Limit,
  type RateLimitStore,
} from './rate-limits.js';
import { clientAddress } from '../net/client-address.js';

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly fingerprint: NetworkFingerprint,
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
    @Inject(RATE_LIMIT_POLICIES)
    private readonly limits: Readonly<Record<Bucket, Limit>>,
    private readonly events: SecurityEventService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const bucket =
      this.reflector.getAllAndOverride<Bucket | undefined>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'global';
    const limit = this.limits[bucket];
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const address = clientAddress(req);
    const network = this.fingerprint.of(address).toString('hex');
    let hit: Hit;
    try {
      hit = await this.store.hit(
        `${KEY_PREFIX}${bucket}:${network}`,
        limit.windowSeconds * 1000,
      );
    } catch (err) {
      this.logger.warn(
        `rate limit store unavailable (${bucket}): ${(err as Error).message}`,
      );
      if (limit.failClosed) {
        throw new ServiceUnavailableException({ error: 'unavailable' });
      }
      return true;
    }
    const cap = limit.networkMax ?? limit.max;
    if (hit.count > cap) {
      if (hit.count === cap + 1) {
        await this.events.record({
          type: 'rate_limit.exceeded',
          severity: 'WARNING',
          network: address,
          reason: bucket,
        });
      }
      http
        .getResponse<Response>()
        .setHeader(
          'Retry-After',
          String(Math.max(1, Math.ceil(hit.ttlMs / 1000))),
        );
      throw new HttpException(
        { error: 'rate_limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
