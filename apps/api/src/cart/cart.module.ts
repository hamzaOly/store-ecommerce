import { RateLimitModule } from '../ratelimit/rate-limit.module.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { CartController } from './cart.controller.js';
import { CartService } from './cart.service.js';

@Module({
  imports: [DatabaseModule, AuthModule, RateLimitModule],
  controllers: [CartController],
  providers: [CartService],
})
export class CartModule {}
