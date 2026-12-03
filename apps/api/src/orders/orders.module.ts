import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CustomerSessionGuard } from '../auth/customer-session.guard.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, CryptoModule],
  controllers: [CheckoutController],
  providers: [CheckoutService, CustomerSessionGuard],
})
export class OrdersModule {}
