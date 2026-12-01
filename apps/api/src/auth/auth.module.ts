import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../audit/audit.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AuthController } from './auth.controller.js';
import { CustomerSessionGuard } from './customer-session.guard.js';
import { OriginGuard } from './origin.guard.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [DatabaseModule, CryptoModule, IdentityModule, AuditModule],
  controllers: [AuthController],
  providers: [
    SessionService,
    CustomerSessionGuard,
    { provide: APP_GUARD, useClass: OriginGuard },
  ],
  exports: [SessionService],
})
export class AuthModule {}
