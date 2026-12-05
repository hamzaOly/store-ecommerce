import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthzService } from '../authz/authz.service.js';
import { PermissionGuard } from '../authz/permission.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { EVIDENCE_STORE, evidenceStoreFromEnv } from '../images/image-store.js';
import { ImagesModule } from '../images/images.module.js';
import { EvidenceService } from '../payments/evidence.service.js';
import { RateLimitModule } from '../ratelimit/rate-limit.module.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { RefundsController } from './refunds.controller.js';
import { RefundsService } from './refunds.service.js';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    AuditModule,
    ImagesModule,
    RateLimitModule,
  ],
  controllers: [RefundsController],
  providers: [
    RefundsService,
    EvidenceService,
    {
      provide: EVIDENCE_STORE,
      useFactory: () => evidenceStoreFromEnv(process.env),
    },
    StaffSessionGuard,
    AuthzService,
    PermissionGuard,
  ],
})
export class RefundsModule {}
