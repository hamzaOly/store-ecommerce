import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { CatalogAdminController } from './catalog-admin.controller.js';
import { CatalogAdminService } from './catalog-admin.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, AuditModule],
  controllers: [CatalogAdminController],
  providers: [
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
    CatalogAdminService,
  ],
})
export class AdminModule {}
