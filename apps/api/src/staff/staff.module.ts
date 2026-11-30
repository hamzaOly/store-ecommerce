import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { StaffAuthService, StaffClock } from './staff-auth.service.js';
import { StaffController } from './staff.controller.js';
import { StaffSessionGuard } from './staff-session.guard.js';

@Module({
  imports: [DatabaseModule, CryptoModule, AuthModule],
  controllers: [StaffController],
  providers: [StaffClock, StaffAuthService, StaffSessionGuard],
})
export class StaffModule {}
