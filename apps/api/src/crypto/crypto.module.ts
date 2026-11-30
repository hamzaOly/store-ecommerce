import { Module } from '@nestjs/common';
import { FieldCipher } from './field-cipher.js';
import { loadKeyring } from './keyring.js';
import { NetworkFingerprint } from './network.js';
import { OtpHasher } from './otp-hash.js';
import { PhoneIndex } from './phone.js';

export const KEYRING_FILES = {
  field: 'FIELD_ENCRYPTION_KEYS_FILE',
  phone: 'PHONE_INDEX_KEYS_FILE',
  otp: 'OTP_HASH_KEYS_FILE',
} as const;

const DEFAULTS = {
  field: '/run/secrets/field_encryption_keys',
  phone: '/run/secrets/phone_index_keys',
  otp: '/run/secrets/otp_hash_keys',
} as const;

export function keyringPath(
  kind: keyof typeof KEYRING_FILES,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env[KEYRING_FILES[kind]] ?? DEFAULTS[kind];
}

@Module({
  providers: [
    {
      provide: FieldCipher,
      useFactory: () => new FieldCipher(loadKeyring(keyringPath('field'))),
    },
    {
      provide: PhoneIndex,
      useFactory: () => new PhoneIndex(loadKeyring(keyringPath('phone'))),
    },
    {
      provide: NetworkFingerprint,
      useFactory: () =>
        new NetworkFingerprint(loadKeyring(keyringPath('phone'))),
    },
    {
      provide: OtpHasher,
      useFactory: () => new OtpHasher(loadKeyring(keyringPath('otp'))),
    },
  ],
  exports: [FieldCipher, PhoneIndex, OtpHasher, NetworkFingerprint],
})
export class CryptoModule {}
