import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Principal } from '../auth/session.service.js';
import { ActorLimiter } from './actor-limiter.js';
import { RATE_LIMIT_KEY, type Bucket } from './rate-limits.js';

@Injectable()
export class ActorRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: ActorLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const bucket = this.reflector.getAllAndOverride<Bucket | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { principal?: Principal }>();
    if (bucket === undefined || req.principal === undefined) {
      return true;
    }
    await this.limiter.consume(
      bucket,
      { userId: req.principal.userId },
      req,
      http.getResponse<Response>(),
    );
    return true;
  }
}
