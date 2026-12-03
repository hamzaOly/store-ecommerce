import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  PaymentMethodsController,
  WalletMethodsAdminController,
  WalletMethodsFinanceController,
} from './wallet-methods.controller.js';
import { WalletMethodsService } from './wallet-methods.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, AuditModule, CryptoModule],
  controllers: [
    WalletMethodsAdminController,
    WalletMethodsFinanceController,
    PaymentMethodsController,
  ],
  providers: [
    WalletMethodsService,
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
})
export class PaymentsModule {}
