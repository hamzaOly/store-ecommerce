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
import {
  MyOrdersService,
  type MyOrder,
  type OrderSummary,
} from './my-orders.service.js';
import { referenceOf } from './reference.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('orders')
@UseGuards(CustomerSessionGuard, ActorRateLimitGuard)
export class MyOrdersController {
  constructor(private readonly orders: MyOrdersService) {}

  @Get()
  list(@Req() req: AuthedRequest): Promise<{ items: OrderSummary[] }> {
    return this.orders.list(req.principal.userId);
  }

  @Get(':reference')
  get(
    @Req() req: AuthedRequest,
    @Param('reference') reference: string,
  ): Promise<MyOrder> {
    return this.orders.get(req.principal.userId, referenceOf(reference));
  }

  @Post(':reference/chat-link-opened')
  @RateLimit('order_link')
  @HttpCode(HttpStatus.NO_CONTENT)
  async opened(
    @Req() req: AuthedRequest,
    @Param('reference') reference: string,
  ): Promise<void> {
    await this.orders.linkOpened(req.principal.userId, referenceOf(reference));
  }
}
