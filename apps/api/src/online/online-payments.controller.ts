import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  CustomerSessionGuard,
  type AuthedRequest,
} from '../auth/customer-session.guard.js';
import { referenceOf } from '../orders/reference.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import {
  OnlinePaymentsService,
  type CaptureView,
  type OnlineState,
} from './online-payments.service.js';

@Controller('orders/:reference/paypal')
@UseGuards(CustomerSessionGuard, ActorRateLimitGuard)
export class OnlinePaymentsController {
  constructor(private readonly online: OnlinePaymentsService) {}

  @Get()
  state(
    @Req() req: AuthedRequest,
    @Param('reference') reference: string,
  ): Promise<OnlineState> {
    return this.online.state(req.principal.userId, referenceOf(reference));
  }

  @Post()
  @RateLimit('online_payment')
  @HttpCode(HttpStatus.OK)
  start(
    @Req() req: AuthedRequest,
    @Param('reference') reference: string,
  ): Promise<{ approveUrl: string }> {
    return this.online.start(req.principal.userId, referenceOf(reference));
  }

  @Post('capture')
  @RateLimit('online_payment')
  @HttpCode(HttpStatus.OK)
  capture(
    @Req() req: AuthedRequest,
    @Param('reference') reference: string,
  ): Promise<CaptureView> {
    return this.online.capture(req.principal.userId, referenceOf(reference));
  }
}
