import { Module } from '@nestjs/common';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [DatabaseModule, CryptoModule],
  controllers: [HealthController],
})
export class AppModule {}
