import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires, RequiresAny } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  parseAuditExport,
  parseAuditQuery,
  parseSecurityQuery,
} from './audit-read.input.js';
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

  @Get('audit-logs.csv')
  @Requires('audit:read_all')
  async export(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const csv = await this.audit.csv(
      req.principal.userId,
      parseAuditExport(query),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="audit.csv"');
    return csv;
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
