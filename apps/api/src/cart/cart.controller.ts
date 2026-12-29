import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { fields, invalid } from '../auth/body.js';
import { clearOptions, cookieOptions, readCookie } from '../auth/cookies.js';
import { SESSION_POLICY } from '../auth/session-policy.js';
import { SessionService } from '../auth/session.service.js';
import { parseCurrency, type Currency } from '../money/currency.js';
import { ActorLimiter } from '../ratelimit/actor-limiter.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import {
  CART,
  CartFullError,
  CartService,
  QuantityUnavailableError,
  VariantUnavailableError,
  type CartOwner,
  type CartView,
} from './cart.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function failure(error: unknown): never {
  if (error instanceof VariantUnavailableError) {
    throw new ConflictException({ error: 'unavailable' });
  }
  if (error instanceof QuantityUnavailableError) {
    throw new ConflictException({ error: 'quantity_unavailable' });
  }
  if (error instanceof CartFullError) {
    throw new ConflictException({ error: 'cart_full' });
  }
  throw error;
}

function variant(id: string): string {
  if (!UUID.test(id)) {
    throw invalid();
  }
  return id.toLowerCase();
}

@Controller('cart')
export class CartController {
  constructor(
    private readonly carts: CartService,
    private readonly sessions: SessionService,
    private readonly limiter: ActorLimiter,
  ) {}

  @Get()
  async view(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('currency') currency?: unknown,
  ): Promise<CartView> {
    const wanted = parseCurrency(currency);
    return this.carts.view(await this.owner(req, res), wanted);
  }

  @Put('items/:variantId')
  @RateLimit('cart_write')
  @HttpCode(HttpStatus.OK)
  async set(
    @Param('variantId') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('currency') currency?: unknown,
  ): Promise<CartView> {
    const input = fields(body, ['quantity']);
    const quantity = input.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      quantity > CART.lineMax
    ) {
      throw invalid();
    }
    return this.apply(req, res, variant(id), quantity, parseCurrency(currency));
  }

  @Delete('items/:variantId')
  @RateLimit('cart_write')
  @HttpCode(HttpStatus.OK)
  async remove(
    @Param('variantId') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('currency') currency?: unknown,
  ): Promise<CartView> {
    return this.apply(req, res, variant(id), 0, parseCurrency(currency));
  }

  private async apply(
    req: Request,
    res: Response,
    id: string,
    quantity: number,
    currency: Currency,
  ) {
    const owner = await this.owner(req, res);
    const subject =
      'userId' in owner
        ? { userId: owner.userId }
        : owner.token === undefined
          ? null
          : { token: owner.token };
    if (subject !== null) {
      await this.limiter.consume('cart_write', subject, req, res);
    }
    const result = await this.carts
      .setQuantity(owner, id, quantity, currency)
      .catch(failure);
    if (result.issuedToken !== null) {
      res.cookie(
        CART.cookie,
        result.issuedToken,
        cookieOptions('lax', CART.anonymousDays * 24 * 60 * 60 * 1000),
      );
    }
    return result.view;
  }

  private async owner(req: Request, res: Response): Promise<CartOwner> {
    const token = readCookie(req, CART.cookie);
    const principal = await this.sessions.authenticate(
      readCookie(req, SESSION_POLICY.CUSTOMER.cookie),
      'CUSTOMER',
    );
    if (principal === null) {
      return { token };
    }
    if (token !== undefined) {
      await this.carts.merge(principal.userId, token);
      res.clearCookie(CART.cookie, clearOptions('lax'));
    }
    return { userId: principal.userId };
  }
}
