import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  FulfilmentService,
  type FulfilmentResult,
} from './fulfilment.service.js';
import { referenceOf } from './reference.js';

@Controller('staff/sales/orders/:reference')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
@Requires('fulfilment:update')
export class FulfilmentController {
  constructor(private readonly fulfilment: FulfilmentService) {}

  @Post('prepared')
  @RateLimit('sales_write')
  @HttpCode(HttpStatus.OK)
  prepared(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<FulfilmentResult> {
    return this.fulfilment.advance(
      req.principal.userId,
      referenceOf(reference),
      'prepared',
    );
  }

  @Post('out')
  @RateLimit('sales_write')
  @HttpCode(HttpStatus.OK)
  out(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<FulfilmentResult> {
    return this.fulfilment.advance(
      req.principal.userId,
      referenceOf(reference),
      'out',
    );
  }

  @Post('delivered')
  @RateLimit('sales_write')
  @HttpCode(HttpStatus.OK)
  delivered(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ): Promise<FulfilmentResult> {
    return this.fulfilment.advance(
      req.principal.userId,
      referenceOf(reference),
      'delivered',
    );
  }
}
