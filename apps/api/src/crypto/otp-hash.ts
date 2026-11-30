import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Keyring } from './keyring.js';

export type OtpPurpose = 'SIGN_IN' | 'PHONE_VERIFY';

export class OtpHasher {
  constructor(private readonly keyring: Keyring) {}

  hash(purpose: OtpPurpose, phoneIndex: Buffer, code: string): Buffer {
    return createHmac('sha256', this.keyring.key(this.keyring.active))
      .update(purpose, 'utf8')
      .update(Buffer.from([0]))
      .update(phoneIndex)
      .update(Buffer.from([0]))
      .update(code, 'utf8')
      .digest();
  }

  matches(
    purpose: OtpPurpose,
    phoneIndex: Buffer,
    code: string,
    stored: Buffer,
  ): boolean {
    const expected = this.hash(purpose, phoneIndex, code);
    return (
      stored.length === expected.length && timingSafeEqual(stored, expected)
    );
  }
}
