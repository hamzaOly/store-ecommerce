import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseWalletMethod } from './wallet-methods.input.js';
import { WalletMethodsService } from './wallet-methods.service.js';

@Controller('staff/config/wallet-methods')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('config:edit')
export class WalletMethodsAdminController {
  constructor(private readonly wallets: WalletMethodsService) {}

  @Get()
  versions(@Req() req: AuthorizedRequest) {
    return this.wallets.versions(req.principal.userId);
  }

  @Post()
  create(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.wallets.create(req.principal.userId, parseWalletMethod(body));
  }
}

@Controller('staff/finance/wallet-methods')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('orders:read_unpaid')
export class WalletMethodsFinanceController {
  constructor(private readonly wallets: WalletMethodsService) {}

  @Get()
  list(@Req() req: AuthorizedRequest) {
    return this.wallets.financeList(req.principal.userId);
  }
}

@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly wallets: WalletMethodsService) {}

  @Get()
  list() {
    return this.wallets.publicList();
  }
}
