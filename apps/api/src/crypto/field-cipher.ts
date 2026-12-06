import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Keyring } from './keyring.js';

const IV_BYTES = 12;
const TAG_BYTES = 16;

export type FieldPurpose =
  | 'user_phones.phone_ciphertext'
  | 'order_versions.address_ciphertext'
  | 'order_delivery_locations.location_ciphertext'
  | 'wallet_methods.payee_ciphertext'
  | 'staff_invites.totp_ciphertext'
  | 'staff_credentials.totp_ciphertext';

export type Sealed = { ciphertext: Buffer; keyVersion: number };

export class FieldCipherError extends Error {}

export class FieldCipher {
  constructor(private readonly keyring: Keyring) {}

  seal(purpose: FieldPurpose, plaintext: string): Sealed {
    if (plaintext.length === 0) {
      throw new FieldCipherError('empty values are not encrypted');
    }
    const keyVersion = this.keyring.active;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(
      'aes-256-gcm',
      this.keyring.key(keyVersion),
      iv,
    );
    cipher.setAAD(Buffer.from(purpose, 'utf8'));
    const body = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return {
      ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]),
      keyVersion,
    };
  }

  open(purpose: FieldPurpose, sealed: Sealed): string {
    const { ciphertext } = sealed;
    if (ciphertext.length <= IV_BYTES + TAG_BYTES) {
      throw new FieldCipherError('ciphertext is too short');
    }
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.keyring.key(sealed.keyVersion),
        ciphertext.subarray(0, IV_BYTES),
        { authTagLength: TAG_BYTES },
      );
      decipher.setAAD(Buffer.from(purpose, 'utf8'));
      decipher.setAuthTag(ciphertext.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
      return Buffer.concat([
        decipher.update(ciphertext.subarray(IV_BYTES + TAG_BYTES)),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new FieldCipherError('ciphertext cannot be decrypted');
    }
  }
}
