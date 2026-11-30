import { createHmac } from 'node:crypto';
import type { Keyring } from './keyring.js';

const E164 = /^\+[1-9][0-9]{7,14}$/;
const SEPARATORS = /[\s\-.()]/g;

export class PhoneFormatError extends Error {}

export function normalizePhone(input: string): string {
  const compact = input.replace(SEPARATORS, '');
  if (!E164.test(compact)) {
    throw new PhoneFormatError('phone number must be in E.164 format');
  }
  return compact;
}

export type PhoneIndexValue = { index: Buffer; keyVersion: number };

export class PhoneIndex {
  constructor(private readonly keyring: Keyring) {}

  index(e164: string): PhoneIndexValue {
    return this.at(e164, this.keyring.active);
  }

  at(e164: string, keyVersion: number): PhoneIndexValue {
    const index = createHmac('sha256', this.keyring.key(keyVersion))
      .update(normalizePhone(e164), 'utf8')
      .digest();
    return { index, keyVersion };
  }
}
