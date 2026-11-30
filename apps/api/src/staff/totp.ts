import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOTP = {
  digits: 6,
  stepSeconds: 30,
  window: 1,
  secretBytes: 20,
} as const;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CODE = /^[0-9]{6}$/;

export function toBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function fromBase32(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.toUpperCase()) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) {
      throw new Error('invalid base32');
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function newTotpSecret(): Buffer {
  return randomBytes(TOTP.secretBytes);
}

export function totpAt(
  secret: Buffer,
  step: number,
  digits: number = TOTP.digits,
): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return (binary % 10 ** digits).toString().padStart(digits, '0');
}

export function matchTotp(
  secret: Buffer,
  code: string,
  nowSeconds: number,
  lastStep: bigint | null,
): number | null {
  if (!CODE.test(code)) {
    return null;
  }
  const current = Math.floor(nowSeconds / TOTP.stepSeconds);
  let found: number | null = null;
  for (let offset = -TOTP.window; offset <= TOTP.window; offset += 1) {
    const step = current + offset;
    const same = timingSafeEqual(
      Buffer.from(totpAt(secret, step)),
      Buffer.from(code),
    );
    if (same && (lastStep === null || BigInt(step) > lastStep)) {
      found = step;
    }
  }
  return found;
}

export function otpauthUri(secret: Buffer, login: string): string {
  const label = encodeURIComponent(`Store:${login}`);
  return `otpauth://totp/${label}?secret=${toBase32(secret)}&issuer=Store&algorithm=SHA1&digits=${TOTP.digits}&period=${TOTP.stepSeconds}`;
}
