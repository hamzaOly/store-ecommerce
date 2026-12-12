import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { readCookie } from './cookies.js';
import { SESSION_POLICY } from './session-policy.js';
import { SessionService, type Principal } from './session.service.js';
import { clientAddress } from '../net/client-address.js';

export type AuthedRequest = Request & { principal: Principal };

@Injectable()
export class CustomerSessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const principal = await this.sessions.authenticate(
      readCookie(req, SESSION_POLICY.CUSTOMER.cookie),
      'CUSTOMER',
      clientAddress(req),
    );
    if (principal === null) {
      throw new UnauthorizedException({ error: 'not_signed_in' });
    }
    req.principal = principal;
    return true;
  }
}
