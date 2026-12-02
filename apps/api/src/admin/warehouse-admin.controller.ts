import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires, RequiresAny } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { isUuid } from './catalog-admin.input.js';
import {
  parseGrantCreate,
  parseLocationCreate,
  parseLocationStatus,
  parseWarehouseCreate,
  parseWarehousePatch,
} from './warehouse-admin.input.js';
import { WarehouseAdminService } from './warehouse-admin.service.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class WarehouseAdminController {
  constructor(private readonly warehouses: WarehouseAdminService) {}

  @Get('warehouses')
  @RequiresAny('config:edit', 'stock:move')
  list(@Req() req: AuthorizedRequest) {
    return this.warehouses.listWarehouses(
      req.principal.userId,
      req.permissions.has('config:edit'),
    );
  }

  @Get('warehouses/:id')
  @RequiresAny('config:edit', 'stock:move')
  one(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.warehouses.getWarehouse(
      req.principal.userId,
      req.permissions.has('config:edit'),
      id(target),
    );
  }

  @Post('warehouses')
  @Requires('config:edit')
  create(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.warehouses.createWarehouse(
      req.principal.userId,
      parseWarehouseCreate(body),
    );
  }

  @Patch('warehouses/:id')
  @Requires('config:edit')
  patch(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.warehouses.patchWarehouse(
      req.principal.userId,
      id(target),
      parseWarehousePatch(body),
    );
  }

  @Post('warehouses/:id/locations')
  @Requires('config:edit')
  createLocation(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.warehouses.createLocation(
      req.principal.userId,
      id(target),
      parseLocationCreate(body).code,
    );
  }

  @Patch('locations/:id')
  @Requires('config:edit')
  locationStatus(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.warehouses.setLocationStatus(
      req.principal.userId,
      id(target),
      parseLocationStatus(body).status,
    );
  }

  @Get('locations/:id/grants')
  @Requires('staff:manage')
  grants(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.warehouses.listGrants(req.principal.userId, id(target));
  }

  @Post('locations/:id/grants')
  @Requires('staff:manage')
  grant(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.warehouses.createGrant(
      req.principal.userId,
      id(target),
      parseGrantCreate(body).userId,
    );
  }

  @Post('location-grants/:id/revoke')
  @HttpCode(200)
  @Requires('staff:manage')
  revoke(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.warehouses.revokeGrant(req.principal.userId, id(target));
  }
}
