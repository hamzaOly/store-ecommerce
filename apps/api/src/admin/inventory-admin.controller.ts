import {
  Body,
  Controller,
  Get,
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
import { parseMovement, parseStockQuery } from './inventory-admin.input.js';
import { InventoryAdminService } from './inventory-admin.service.js';

@Controller('staff/inventory')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class InventoryAdminController {
  constructor(private readonly inventory: InventoryAdminService) {}

  @Get()
  @Requires('stock:move')
  balances(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.balances(
      req.principal.userId,
      req.permissions.has('config:edit'),
      parseStockQuery(query, ['variantId', 'locationId', 'limit', 'offset']),
    );
  }

  @Get('movements')
  @Requires('stock:move')
  movements(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.inventory.movements(
      req.principal.userId,
      req.permissions.has('config:edit'),
      parseStockQuery(query, [
        'inventoryId',
        'variantId',
        'locationId',
        'limit',
        'offset',
      ]),
    );
  }

  @Post('movements')
  @Requires('stock:move')
  async record(
    @Req() req: AuthorizedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventory.record(
      req.principal.userId,
      parseMovement(body),
    );
    res.status(result.replayed ? 200 : 201);
    return result;
  }

  @Get('reconciliation')
  @Requires('audit:read_all')
  reconciliation(@Req() req: AuthorizedRequest) {
    return this.inventory.reconciliation(req.principal.userId);
  }
}
