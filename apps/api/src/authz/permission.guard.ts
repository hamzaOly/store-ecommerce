import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SecurityEventService } from '../audit/security-event.service.js';
import type { AuthedRequest } from '../auth/customer-session.guard.js';
import { AuthzService } from './authz.service.js';
import {
  AUTHZ_KEY,
  STEP_UP_PERMISSIONS,
  type AuthzRule,
  type Permission,
} from './permissions.js';
import { stepUpSkipEnabled } from './step-up-skip.js';
import { clientAddress } from '../net/client-address.js';

export type AuthorizedRequest = AuthedRequest & {
  permissions: Set<Permission>;
};

@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly skipStepUp = stepUpSkipEnabled();

  constructor(
    private readonly reflector: Reflector,
    private readonly authz: AuthzService,
    private readonly events: SecurityEventService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AuthzRule | undefined>(
      AUTHZ_KEY,
      [context.getHandler(), context.getClass()],
    );
    const req = context.switchToHttp().getRequest<AuthorizedRequest>();
    if (
      rule === undefined ||
      rule.permissions.length === 0 ||
      req.principal?.audience !== 'STAFF'
    ) {
      await this.denied(req, 'no_rule_or_not_staff');
      throw new ForbiddenException({ error: 'forbidden' });
    }
    const held = await this.authz.permissionsFor(req.principal.userId);
    const granted =
      rule.mode === 'all'
        ? rule.permissions.every((p) => held.has(p))
        : rule.permissions.some((p) => held.has(p));
    if (!granted) {
      await this.denied(req, 'permission');
      throw new ForbiddenException({ error: 'forbidden' });
    }
    const needsStepUp = rule.permissions.some(
      (p) => held.has(p) && STEP_UP_PERMISSIONS.has(p),
    );
    if (needsStepUp && !this.skipStepUp && !req.principal.mfaFresh) {
      await this.denied(req, 'step_up_required');
      throw new ForbiddenException({ error: 'step_up_required' });
    }
    req.permissions = held;
    return true;
  }

  private denied(req: AuthorizedRequest, reason: string): Promise<void> {
    return this.events.record({
      type: 'authz.denied',
      severity: 'WARNING',
      userId: req.principal?.userId ?? null,
      network: clientAddress(req),
      reason,
    });
  }
}
