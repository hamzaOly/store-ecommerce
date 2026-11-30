import { createHmac } from 'node:crypto';
import type { Keyring } from './keyring.js';

const MAPPED_IPV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

export function normalizeAddress(address: string): string {
  const trimmed = address.trim().toLowerCase();
  const mapped = MAPPED_IPV4.exec(trimmed);
  return mapped ? mapped[1] : trimmed;
}

export class NetworkFingerprint {
  constructor(private readonly keyring: Keyring) {}

  of(address: string): Buffer {
    return createHmac('sha256', this.keyring.key(this.keyring.active))
      .update('network', 'utf8')
      .update(Buffer.from([0]))
      .update(normalizeAddress(address), 'utf8')
      .digest();
  }
}
