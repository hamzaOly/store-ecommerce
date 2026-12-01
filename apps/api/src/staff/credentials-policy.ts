import { createHash, randomBytes } from 'node:crypto';
import { toBase32 } from './totp.js';

export const PASSWORD = { min: 12, max: 128 } as const;
export const RECOVERY_CODES = 10;
export const LOGIN_NAME = /^[a-z][a-z0-9._-]{2,31}$/;
export const SIGN_IN_PAUSE = {
  failures: 5,
  windowMinutes: 15,
  pauseMinutes: 15,
} as const;

const COMMON = new Set([
  '123456789012',
  '1234567890123',
  '12345678901234',
  '123456789123',
  '111111111111',
  '000000000000',
  'qwertyuiop123',
  'qwertyuiopasdf',
  'qwerty123456',
  '1q2w3e4r5t6y',
  '1qaz2wsx3edc',
  'zaq12wsxcde3',
  'password1234',
  'password12345',
  'password123456',
  'passwordpassword',
  'iloveyou1234',
  'administrator',
  'administrator1',
  'admin1234567',
  'adminadminadmin',
  'welcome12345',
  'welcome123456',
  'letmein12345',
  'changeme1234',
  'abcdefghijkl',
  'abcdef123456',
  'abc123456789',
  'football1234',
  'monkey123456',
  'sunshine1234',
  'princess1234',
  'baseball1234',
  'superman1234',
  'trustno11234',
  'starwars1234',
  'kuwait123456',
  'kuwait2026kw',
  'store1234567',
  'storepassword',
]);

export function passwordProblem(
  password: string,
  login: string,
): string | null {
  const length = Array.from(password).length;
  if (length < PASSWORD.min || length > PASSWORD.max) {
    return 'length';
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) {
    return 'common';
  }
  if (/^(.)\1+$/u.test(password)) {
    return 'repeated';
  }
  if (login !== '' && lower.includes(login.toLowerCase())) {
    return 'login_name';
  }
  return null;
}

export function newRecoveryCode(): string {
  const raw = toBase32(randomBytes(10)).toLowerCase();
  return raw.match(/.{4}/g)?.join('-') ?? raw;
}

export function normalizeRecoveryCode(input: string): string | null {
  const compact = input.replace(/[\s-]/g, '').toLowerCase();
  return /^[a-z2-7]{16}$/.test(compact) ? compact : null;
}

export function recoveryCodeHash(credentialId: string, code: string): Buffer {
  return createHash('sha256')
    .update(credentialId, 'utf8')
    .update(Buffer.from([0]))
    .update(code, 'utf8')
    .digest();
}
