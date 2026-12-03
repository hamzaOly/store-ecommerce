import {
  Body,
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
import { parseInboxQuery, parseReceipt } from './finance-inbox.input.js';
import {
  FinanceInboxService,
  type InboxDetail,
  type InboxItem,
} from './finance-inbox.service.js';
import { referenceOf } from './reference.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('staff/finance/orders')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
@Requires('orders:read_unpaid')
export class FinanceInboxController {
  constructor(private readonly inbox: FinanceInboxService) {}

  @Get()
  list(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<{ items: InboxItem[]; total: number }> {
    return this.inbox.list(req.principal.userId, parseInboxQuery(query));
  }

  @Get(':reference')
  get(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<InboxDetail> {
    return this.inbox.get(req.principal.userId, referenceOf(reference));
  }

  @Post(':reference/message-receipt')
  @RateLimit('finance_write')
  @HttpCode(HttpStatus.CREATED)
  confirm(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.inbox.confirmReceipt(
      req.principal.userId,
      referenceOf(reference),
      parseReceipt(body).senderPhone,
    );
  }
}
