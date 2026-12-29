import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { CustomerIdentityService } from './customer-identity.service.js';
import { GoogleKeys } from './google-keys.js';
import { IdTokenVerifier, loadJwks } from './id-token.js';
import { OtpCodes, otpCodesFromEnv } from './otp-code.js';
import { chooseOtpSender, FakeOtpSender, OtpSender } from './otp-sender.js';
import { OtpService } from './otp.service.js';

export function idTokenVerifier(env: NodeJS.ProcessEnv = process.env) {
  const online =
    (env.GOOGLE_CLIENT_ID ?? '') !== '' &&
    (env.IDENTITY_JWKS_FILE ?? '') === '';
  return new IdTokenVerifier({
    audiences: { GOOGLE: env.GOOGLE_CLIENT_ID, APPLE: env.APPLE_CLIENT_ID },
    keys: loadJwks(env.IDENTITY_JWKS_FILE),
    ...(online ? { remote: { GOOGLE: new GoogleKeys() } } : {}),
  });
}

@Module({
  imports: [DatabaseModule, CryptoModule],
  providers: [
    FakeOtpSender,
    {
      provide: OtpSender,
      useFactory: (fake: FakeOtpSender) => chooseOtpSender(fake),
      inject: [FakeOtpSender],
    },
    { provide: IdTokenVerifier, useFactory: () => idTokenVerifier() },
    { provide: OtpCodes, useFactory: () => otpCodesFromEnv() },
    OtpService,
    CustomerIdentityService,
  ],
  exports: [OtpService, CustomerIdentityService, OtpSender, FakeOtpSender],
})
export class IdentityModule {}
