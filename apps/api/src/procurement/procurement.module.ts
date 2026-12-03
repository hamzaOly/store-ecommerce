import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { RateLimitModule } from '../ratelimit/rate-limit.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { ProcurementController } from './procurement.controller.js';
import { ProcurementService } from './procurement.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, AuditModule, RateLimitModule],
  controllers: [ProcurementController],
  providers: [
    ProcurementService,
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
})
export class ProcurementModule {}
