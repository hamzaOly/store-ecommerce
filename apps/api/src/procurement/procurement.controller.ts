import {
  Body,
  Controller,
  Get,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { isUuid } from '../admin/catalog-admin.input.js';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { referenceOf } from '../orders/reference.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  parseCheck,
  parseConfirmation,
  parseFailure,
  parseListQuery,
  parseMark,
  parsePurchaseOrder,
  parseReplacement,
} from './procurement.input.js';
import { ProcurementService } from './procurement.service.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff/suppliers')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
@Requires('suppliers:operate')
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}

  @Get('orders')
  list(@Req() req: AuthorizedRequest, @Query() query: Record<string, unknown>) {
    return this.procurement.list(req.principal.userId, parseListQuery(query));
  }

  @Get('orders/:reference')
  get(@Req() req: AuthorizedRequest, @Param('reference') reference: string) {
    return this.procurement.get(req.principal.userId, referenceOf(reference));
  }

  @Post('orders/:reference/checks')
  @RateLimit('supplier_write')
  check(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.procurement.check(
      req.principal.userId,
      referenceOf(reference),
      parseCheck(body),
    );
  }

  @Post('orders/:reference/purchase-orders')
  @RateLimit('supplier_write')
  async create(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.procurement.createPurchaseOrder(
      req.principal.userId,
      referenceOf(reference),
      parsePurchaseOrder(body),
    );
    res.status(result.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  @Post('orders/:reference/versions')
  @RateLimit('supplier_write')
  replace(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.procurement.replace(
      req.principal.userId,
      referenceOf(reference),
      parseReplacement(body),
    );
  }

  @Post('purchase-orders/:id/confirmations')
  @RateLimit('supplier_write')
  confirm(
    @Req() req: AuthorizedRequest,
    @Param('id') poId: string,
    @Body() body: unknown,
  ) {
    return this.procurement.confirm(
      req.principal.userId,
      id(poId),
      parseConfirmation(body),
    );
  }

  @Post('purchase-orders/:id/failures')
  @RateLimit('supplier_write')
  fail(
    @Req() req: AuthorizedRequest,
    @Param('id') poId: string,
    @Body() body: unknown,
  ) {
    return this.procurement.fail(
      req.principal.userId,
      id(poId),
      parseFailure(body),
    );
  }

  @Post('purchase-orders/:id/status')
  @RateLimit('supplier_write')
  mark(
    @Req() req: AuthorizedRequest,
    @Param('id') poId: string,
    @Body() body: unknown,
  ) {
    return this.procurement.mark(
      req.principal.userId,
      id(poId),
      parseMark(body),
    );
  }
}
