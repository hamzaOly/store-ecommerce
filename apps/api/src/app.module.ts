import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IdentityModule } from './identity/identity.module.js';
import { RateLimitModule } from './ratelimit/rate-limit.module.js';
import { StaffModule } from './staff/staff.module.js';

@Module({
  imports: [
    DatabaseModule,
    CryptoModule,
    RateLimitModule,
    IdentityModule,
    AuthModule,
    StaffModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
