import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { ImagesModule } from '../images/images.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { CatalogAdminController } from './catalog-admin.controller.js';
import { CatalogAdminService } from './catalog-admin.service.js';
import { ImageAdminController } from './image-admin.controller.js';
import { ImageAdminService } from './image-admin.service.js';
import { InventoryAdminController } from './inventory-admin.controller.js';
import { InventoryAdminService } from './inventory-admin.service.js';
import { PricingAdminController } from './pricing-admin.controller.js';
import { PricingAdminService } from './pricing-admin.service.js';
import { QuickProductController } from './quick-product.controller.js';
import { QuickProductService } from './quick-product.service.js';
import { SupplierAdminController } from './supplier-admin.controller.js';
import { SupplierAdminService } from './supplier-admin.service.js';
import { WarehouseAdminController } from './warehouse-admin.controller.js';
import { WarehouseAdminService } from './warehouse-admin.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, AuditModule, ImagesModule],
  controllers: [
    CatalogAdminController,
    WarehouseAdminController,
    InventoryAdminController,
    PricingAdminController,
    SupplierAdminController,
    ImageAdminController,
    QuickProductController,
  ],
  providers: [
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
    CatalogAdminService,
    WarehouseAdminService,
    InventoryAdminService,
    PricingAdminService,
    SupplierAdminService,
    ImageAdminService,
    QuickProductService,
  ],
})
export class AdminModule {}
