import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../audit/audit.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { ActorLimiter } from './actor-limiter.js';
import { ActorRateLimitGuard } from './actor-rate-limit.guard.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import {
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
  RATE_LIMITS,
} from './rate-limits.js';
import { RedisRateLimitStore, redisSettings } from './redis-store.js';

@Module({
  imports: [CryptoModule, AuditModule],
  providers: [
    { provide: RATE_LIMIT_POLICIES, useValue: RATE_LIMITS },
    {
      provide: RATE_LIMIT_STORE,
      useFactory: () => new RedisRateLimitStore(redisSettings()),
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    ActorLimiter,
    ActorRateLimitGuard,
  ],
  exports: [ActorLimiter, ActorRateLimitGuard],
})
export class RateLimitModule {}
