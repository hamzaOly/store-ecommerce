import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CustomerSessionGuard } from '../auth/customer-session.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { RateLimitModule } from '../ratelimit/rate-limit.module.js';
import { OnlinePaymentsController } from './online-payments.controller.js';
import {
  OnlinePaymentsService,
  STORE_URL,
  storeUrl,
} from './online-payments.service.js';
import { PAYPAL_CLIENT, paypalFromEnv } from './paypal.client.js';
import { StoreOptionsController } from './store-options.controller.js';

@Module({
  imports: [DatabaseModule, AuthModule, PaymentsModule, RateLimitModule],
  controllers: [OnlinePaymentsController, StoreOptionsController],
  providers: [
    OnlinePaymentsService,
    CustomerSessionGuard,
    { provide: PAYPAL_CLIENT, useFactory: () => paypalFromEnv() },
    { provide: STORE_URL, useFactory: () => storeUrl() },
  ],
})
export class OnlineModule {}
