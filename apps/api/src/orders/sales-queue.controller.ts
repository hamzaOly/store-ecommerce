import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { referenceOf } from './reference.js';
import { parseSalesQuery } from './sales-queue.input.js';
import {
  SalesQueueService,
  type SalesDetail,
  type SalesItem,
  type SalesMessage,
} from './sales-queue.service.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
@Requires('orders:read_paid')
export class SalesQueueController {
  constructor(private readonly sales: SalesQueueService) {}

  @Get('sales/orders')
  list(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<{ items: SalesItem[]; total: number }> {
    return this.sales.list(req.principal.userId, parseSalesQuery(query));
  }

  @Get('sales/orders/:reference')
  get(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<SalesDetail> {
    return this.sales.get(req.principal.userId, referenceOf(reference));
  }

  @Get('finance/orders/:reference/sales-message')
  message(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<SalesMessage> {
    return this.sales.message(req.principal.userId, referenceOf(reference));
  }

  @Post('finance/orders/:reference/sales-link-opened')
  @RateLimit('sales_write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async opened(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<void> {
    await this.sales.linkOpened(req.principal.userId, referenceOf(reference));
  }
}
