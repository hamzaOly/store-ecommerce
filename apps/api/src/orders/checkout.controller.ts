import {
  Body,
  Controller,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  CustomerSessionGuard,
  type AuthedRequest,
} from '../auth/customer-session.guard.js';
import { parseCheckout } from './checkout.input.js';
import { CheckoutService } from './checkout.service.js';
import type { OrderView } from './order-view.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('checkout')
@UseGuards(CustomerSessionGuard, ActorRateLimitGuard)
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post()
  @RateLimit('checkout')
  async place(
    @Req() req: AuthedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ order: OrderView }> {
    const input = parseCheckout(body);
    const result = await this.checkout.place(req.principal.userId, input);
    res.status(result.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return { order: result.order };
  }
}
