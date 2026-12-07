import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CustomerSessionGuard } from '../auth/customer-session.guard.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { NotifyModule } from '../notify/notify.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { FulfilmentController } from './fulfilment.controller.js';
import { FulfilmentService } from './fulfilment.service.js';
import { FinanceInboxController } from './finance-inbox.controller.js';
import { FinanceInboxService } from './finance-inbox.service.js';
import { MyOrdersController } from './my-orders.controller.js';
import { MyOrdersService } from './my-orders.service.js';
import { SalesQueueController } from './sales-queue.controller.js';
import { SalesQueueService } from './sales-queue.service.js';
import { RateLimitModule } from '../ratelimit/rate-limit.module.js';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    CryptoModule,
    AuditModule,
    NotifyModule,
    RateLimitModule,
  ],
  controllers: [
    CheckoutController,
    MyOrdersController,
    FinanceInboxController,
    SalesQueueController,
    FulfilmentController,
  ],
  providers: [
    CheckoutService,
    MyOrdersService,
    FinanceInboxService,
    SalesQueueService,
    FulfilmentService,
    CustomerSessionGuard,
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
})
export class OrdersModule {}
