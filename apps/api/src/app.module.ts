import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CartModule } from './cart/cart.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IdentityModule } from './identity/identity.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { HoldsModule } from './holds/holds.module.js';
import { OnlineModule } from './online/online.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PoliciesModule } from './policies/policies.module.js';
import { ProcurementModule } from './procurement/procurement.module.js';
import { RateLimitModule } from './ratelimit/rate-limit.module.js';
import { RefundsModule } from './refunds/refunds.module.js';
import { AuditReadModule } from './audit/audit-read.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { HttpDrainService } from './shutdown/http-drain.service.js';
import { StaffModule } from './staff/staff.module.js';

@Module({
  imports: [
    DatabaseModule,
    CryptoModule,
    RateLimitModule,
    IdentityModule,
    AuthModule,
    StaffModule,
    AdminModule,
    CatalogModule,
    CartModule,
    OrdersModule,
    ProcurementModule,
    PoliciesModule,
    PaymentsModule,
    OnlineModule,
    RefundsModule,
    ReportsModule,
    AuditReadModule,
    HoldsModule,
  ],
  controllers: [HealthController],
  providers: [HttpDrainService],
})
export class AppModule {}
