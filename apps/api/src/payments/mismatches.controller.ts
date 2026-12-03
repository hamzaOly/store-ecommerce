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
import { referenceOf } from '../orders/reference.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseCancel, parseExceptionQuery } from './mismatches.input.js';
import { MismatchesService } from './mismatches.service.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
export class MismatchesController {
  constructor(private readonly mismatches: MismatchesService) {}

  @Get('payment-exceptions')
  @Requires('orders:read_unpaid')
  exceptions(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.mismatches.exceptions(
      req.principal.userId,
      parseExceptionQuery(query),
    );
  }

  @Post('finance/orders/:reference/underpayment-notice')
  @RateLimit('finance_write')
  @Requires('orders:read_unpaid')
  @HttpCode(HttpStatus.OK)
  notice(@Req() req: AuthorizedRequest, @Param('reference') reference: string) {
    return this.mismatches.notice(req.principal.userId, referenceOf(reference));
  }

  @Post('finance/orders/:reference/cancel')
  @RateLimit('finance_write')
  @Requires('payments:verify')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.mismatches.cancel(
      req.principal.userId,
      referenceOf(reference),
      parseCancel(body),
    );
  }
}
