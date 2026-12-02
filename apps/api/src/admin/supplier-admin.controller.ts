import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { isUuid } from './catalog-admin.input.js';
import {
  parseAt,
  parseObservation,
  parseOfferCost,
  parseOfferCreate,
  parseOfferPatch,
  parseOfferQuery,
  parseSupplierCreate,
  parseSupplierPatch,
} from './supplier-admin.input.js';
import { SupplierAdminService } from './supplier-admin.service.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class SupplierAdminController {
  constructor(private readonly suppliers: SupplierAdminService) {}

  @Get('suppliers')
  @Requires('config:edit')
  list(@Req() req: AuthorizedRequest) {
    return this.suppliers.listSuppliers(req.principal.userId);
  }

  @Post('suppliers')
  @Requires('config:edit')
  create(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.suppliers.createSupplier(
      req.principal.userId,
      parseSupplierCreate(body),
    );
  }

  @Patch('suppliers/:id')
  @Requires('config:edit')
  patch(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.suppliers.patchSupplier(
      req.principal.userId,
      id(target),
      parseSupplierPatch(body),
    );
  }

  @Post('suppliers/:id/offers')
  @Requires('config:edit')
  createOffer(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.suppliers.createOffer(
      req.principal.userId,
      id(target),
      parseOfferCreate(body),
    );
  }

  @Get('offers')
  @Requires('config:edit')
  offers(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.suppliers.listOffers(
      req.principal.userId,
      parseOfferQuery(query),
    );
  }

  @Get('offers/:id')
  @Requires('config:edit')
  offer(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.suppliers.getOffer(
      req.principal.userId,
      id(target),
      parseAt(query),
    );
  }

  @Patch('offers/:id')
  @Requires('config:edit')
  patchOffer(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.suppliers.patchOffer(
      req.principal.userId,
      id(target),
      parseOfferPatch(body),
    );
  }

  @Get('offers/:id/availability')
  @Requires('catalog:edit')
  observations(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.suppliers.listObservations(
      req.principal.userId,
      id(target),
      50,
    );
  }

  @Post('offers/:id/availability')
  @Requires('catalog:edit')
  async observe(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.suppliers.observe(
      req.principal.userId,
      id(target),
      parseObservation(body),
    );
    res.status(result.replayed ? 200 : 201);
    return result;
  }

  @Get('offers/:id/costs')
  @Requires('costs:read')
  costs(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.suppliers.listCosts(req.principal.userId, id(target));
  }

  @Post('offers/:id/costs')
  @Requires('costs:edit')
  setCost(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    const input = parseOfferCost(body);
    return this.suppliers.setCost(
      req.principal.userId,
      id(target),
      input.costFils,
      input.validUntil,
    );
  }
}
