import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { SecurityEventService } from './security-event.service.js';

@Module({
  imports: [DatabaseModule, CryptoModule],
  providers: [SecurityEventService],
  exports: [SecurityEventService],
})
export class AuditModule {}
