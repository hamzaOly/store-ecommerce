import { Module } from '@nestjs/common';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IdentityModule } from './identity/identity.module.js';

@Module({
  imports: [DatabaseModule, CryptoModule, IdentityModule],
  controllers: [HealthController],
})
export class AppModule {}
