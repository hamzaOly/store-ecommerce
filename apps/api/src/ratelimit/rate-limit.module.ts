import { Logger, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../audit/audit.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { ActorLimiter } from './actor-limiter.js';
import { ActorRateLimitGuard } from './actor-rate-limit.guard.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import {
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
  rateLimitScale,
  scaledRateLimits,
} from './rate-limits.js';
import { RedisRateLimitStore, redisSettings } from './redis-store.js';

@Module({
  imports: [CryptoModule, AuditModule],
  providers: [
    {
      provide: RATE_LIMIT_POLICIES,
      useFactory: () => {
        const scale = rateLimitScale();
        if (scale > 1) {
          new Logger('RateLimit').warn(
            `DEV_RATE_LIMIT_SCALE=${scale} is set: request limits are multiplied. Local testing only.`,
          );
        }
        return scaledRateLimits(scale);
      },
    },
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
