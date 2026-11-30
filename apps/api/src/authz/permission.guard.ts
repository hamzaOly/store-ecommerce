import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../auth/customer-session.guard.js';
import { AuthzService } from './authz.service.js';
import {
  AUTHZ_KEY,
  STEP_UP_PERMISSIONS,
  type AuthzRule,
  type Permission,
} from './permissions.js';

export type AuthorizedRequest = AuthedRequest & {
  permissions: Set<Permission>;
};

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authz: AuthzService,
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
      throw new ForbiddenException({ error: 'forbidden' });
    }
    const held = await this.authz.permissionsFor(req.principal.userId);
    const granted =
      rule.mode === 'all'
        ? rule.permissions.every((p) => held.has(p))
        : rule.permissions.some((p) => held.has(p));
    if (!granted) {
      throw new ForbiddenException({ error: 'forbidden' });
    }
    const needsStepUp = rule.permissions.some(
      (p) => held.has(p) && STEP_UP_PERMISSIONS.has(p),
    );
    if (needsStepUp && !req.principal.mfaFresh) {
      throw new ForbiddenException({ error: 'step_up_required' });
    }
    req.permissions = held;
    return true;
  }
}
