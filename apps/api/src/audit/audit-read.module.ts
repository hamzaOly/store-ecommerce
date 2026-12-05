import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { AuditReadController } from './audit-read.controller.js';
import { AuditReadService } from './audit-read.service.js';
import { AuditModule } from './audit.module.js';

@Module({
  imports: [DatabaseModule, AuthModule, AuditModule],
  controllers: [AuditReadController],
  providers: [
    AuditReadService,
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
})
export class AuditReadModule {}
