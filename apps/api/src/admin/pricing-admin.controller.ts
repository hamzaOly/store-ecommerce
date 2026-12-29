import {
  Body,
  Controller,
  Get,
  NotFoundException,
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
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { isUuid } from './catalog-admin.input.js';
import { parseAmount, parsePrice } from './pricing-admin.input.js';
import { PricingAdminService } from './pricing-admin.service.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff/variants')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class PricingAdminController {
  constructor(private readonly pricing: PricingAdminService) {}

  @Get(':id/prices')
  @Requires('prices:edit')
  prices(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.pricing.list(req.principal.userId, 'price', id(target));
  }

  @Post(':id/prices')
  @Requires('prices:edit')
  setPrice(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    const { amount, currency } = parsePrice(body);
    return this.pricing.set(
      req.principal.userId,
      'price',
      id(target),
      amount,
      currency,
    );
  }

  @Get(':id/costs')
  @Requires('costs:read')
  costs(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.pricing.list(req.principal.userId, 'cost', id(target));
  }

  @Post(':id/costs')
  @Requires('costs:edit')
  setCost(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.pricing.set(
      req.principal.userId,
      'cost',
      id(target),
      parseAmount(body, 'costFils'),
    );
  }
}
