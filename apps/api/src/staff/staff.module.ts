import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { PASSWORD_GATE, PasswordGate } from './password-gate.js';
import { StaffAuthService, StaffClock } from './staff-auth.service.js';
import { StaffOrdersController } from './staff-orders.controller.js';
import { StaffOrdersService } from './staff-orders.service.js';
import { StaffController } from './staff.controller.js';
import { StaffSessionGuard } from './staff-session.guard.js';

@Module({
  imports: [DatabaseModule, CryptoModule, AuthModule, AuditModule],
  controllers: [StaffController, StaffOrdersController],
  providers: [
    StaffClock,
    {
      provide: PasswordGate,
      useFactory: () => new PasswordGate(PASSWORD_GATE),
    },
    StaffAuthService,
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
    StaffOrdersService,
  ],
})
export class StaffModule {}
