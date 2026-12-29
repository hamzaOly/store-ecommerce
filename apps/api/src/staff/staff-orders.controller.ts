import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthedRequest } from '../auth/customer-session.guard.js';
import { AuthzService } from '../authz/authz.service.js';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { RequiresAny } from '../authz/permissions.js';
import { StaffOrdersService } from './staff-orders.service.js';
import { StaffSessionGuard } from './staff-session.guard.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCE = /^ST-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

function notFound(): NotFoundException {
  return new NotFoundException({ error: 'not_found' });
}

@Controller('staff')
export class StaffOrdersController {
  constructor(
    private readonly authz: AuthzService,
    private readonly orders: StaffOrdersService,
  ) {}

  @Get('me/permissions')
  @UseGuards(StaffSessionGuard)
  async permissions(
    @Req() req: AuthedRequest,
  ): Promise<{ permissions: string[] }> {
    return {
      permissions: [...(await this.authz.permissionsFor(req.principal.userId))],
    };
  }

  @Get('orders/:id')
  @UseGuards(StaffSessionGuard, PermissionGuard)
  @RequiresAny(
    'orders:read_unpaid',
    'orders:read_paid',
    'orders:read_fulfilment',
  )
  async order(@Param('id') id: string, @Req() req: AuthorizedRequest) {
    if (!UUID.test(id)) {
      throw notFound();
    }
    const view = await this.orders.order(
      req.principal.userId,
      id,
      req.permissions,
    );
    if (view === null) {
      throw notFound();
    }
    return view;
  }

  @Get('orders/:id/contact')
  @UseGuards(StaffSessionGuard, PermissionGuard)
  @RequiresAny(
    'customers:read_phone_unpaid',
    'customers:read_phone_paid',
    'customers:read_location_unpaid',
    'customers:read_location_paid',
  )
  async contact(@Param('id') id: string, @Req() req: AuthorizedRequest) {
    if (!UUID.test(id) && !REFERENCE.test(id)) {
      throw notFound();
    }
    const view = await this.orders.contact(
      req.principal.userId,
      id,
      req.permissions,
    );
    if (view === null) {
      throw notFound();
    }
    return view;
  }
}
