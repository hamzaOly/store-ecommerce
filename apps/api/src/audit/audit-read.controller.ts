import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires, RequiresAny } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseAuditQuery, parseSecurityQuery } from './audit-read.input.js';
import { AuditReadService } from './audit-read.service.js';

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class AuditReadController {
  constructor(private readonly audit: AuditReadService) {}

  @Get('audit-logs')
  @RequiresAny('audit:read_all', 'audit:read_finance')
  logs(@Req() req: AuthorizedRequest, @Query() query: Record<string, unknown>) {
    return this.audit.logs(
      req.principal.userId,
      req.permissions.has('audit:read_all'),
      parseAuditQuery(query),
    );
  }

  @Get('security-events')
  @Requires('audit:read_all')
  events(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.audit.events(req.principal.userId, parseSecurityQuery(query));
  }
}
