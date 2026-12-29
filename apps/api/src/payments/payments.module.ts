import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EVIDENCE_STORE, evidenceStoreFromEnv } from '../images/image-store.js';
import { ImagesModule } from '../images/images.module.js';
import { ClaimsController } from './claims.controller.js';
import { ClaimsService } from './claims.service.js';
import { EvidenceService } from './evidence.service.js';
import { VerificationsController } from './verifications.controller.js';
import { VerificationsService } from './verifications.service.js';
import { MismatchesController } from './mismatches.controller.js';
import { MismatchesService } from './mismatches.service.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  PaymentMethodsController,
  WalletMethodsAdminController,
  WalletMethodsFinanceController,
} from './wallet-methods.controller.js';
import { WalletMethodsService } from './wallet-methods.service.js';
import { RateLimitModule } from '../ratelimit/rate-limit.module.js';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    AuditModule,
    CryptoModule,
    ImagesModule,
    RateLimitModule,
  ],
  controllers: [
    WalletMethodsAdminController,
    WalletMethodsFinanceController,
    PaymentMethodsController,
    ClaimsController,
    VerificationsController,
    MismatchesController,
  ],
  providers: [
    WalletMethodsService,
    ClaimsService,
    VerificationsService,
    MismatchesService,
    EvidenceService,
    {
      provide: EVIDENCE_STORE,
      useFactory: () => evidenceStoreFromEnv(process.env),
    },
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
  exports: [VerificationsService],
})
export class PaymentsModule {}
