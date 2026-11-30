import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IdentityModule } from './identity/identity.module.js';

@Module({
  imports: [DatabaseModule, CryptoModule, IdentityModule, AuthModule],
  controllers: [HealthController],
})
export class AppModule {}
