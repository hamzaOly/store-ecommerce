import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseRange, parseRevenue } from './reports.input.js';
import { ReportsService } from './reports.service.js';

@Controller('staff/reports')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('costs:read')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('revenue')
  revenue(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.reports.revenue(req.principal.userId, parseRevenue(query));
  }

  @Get('suppliers')
  suppliers(@Req() req: AuthorizedRequest) {
    return this.reports.suppliers(req.principal.userId);
  }

  @Get('open-refunds')
  openRefunds(@Req() req: AuthorizedRequest) {
    return this.reports.openRefunds(req.principal.userId);
  }

  @Get('postings.csv')
  async postings(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const csv = await this.reports.postingsCsv(
      req.principal.userId,
      parseRange(query),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="postings.csv"');
    return csv;
  }
}
