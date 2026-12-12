import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { readCookie } from '../auth/cookies.js';
import type { AuthedRequest } from '../auth/customer-session.guard.js';
import { SESSION_POLICY } from '../auth/session-policy.js';
import { SessionService } from '../auth/session.service.js';
import { clientAddress } from '../net/client-address.js';

@Injectable()
export class StaffSessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const principal = await this.sessions.authenticate(
      readCookie(req, SESSION_POLICY.STAFF.cookie),
      'STAFF',
      clientAddress(req),
    );
    if (principal === null) {
      throw new UnauthorizedException({ error: 'not_signed_in' });
    }
    req.principal = principal;
    return true;
  }
}
