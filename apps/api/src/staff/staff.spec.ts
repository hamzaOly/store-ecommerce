import {
  newRecoveryCode,
  normalizeRecoveryCode,
  passwordProblem,
  recoveryCodeHash,
} from './credentials-policy.js';
import {
  fromBase32,
  matchTotp,
  newTotpSecret,
  otpauthUri,
  toBase32,
  totpAt,
} from './totp.js';

const rfcSecret = Buffer.from('12345678901234567890', 'ascii');

describe('TOTP', () => {
  it('matches the RFC 6238 SHA-1 test vectors', () => {
    expect(totpAt(rfcSecret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(totpAt(rfcSecret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(totpAt(rfcSecret, Math.floor(1234567890 / 30), 8)).toBe('89005924');
    expect(totpAt(rfcSecret, Math.floor(2000000000 / 30), 8)).toBe('69279037');
  });

  it('encodes base32 as RFC 4648 without padding', () => {
    expect(toBase32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(fromBase32('MZXW6YTBOI').toString()).toBe('foobar');
    const secret = newTotpSecret();
    expect(secret).toHaveLength(20);
    expect(fromBase32(toBase32(secret))).toEqual(secret);
    expect(() => fromBase32('MZ1')).toThrow('invalid base32');
  });

  it('accepts one step either side and never an older or equal step', () => {
    const now = 1_800_000_000;
    const step = Math.floor(now / 30);
    for (const offset of [-1, 0, 1]) {
      expect(
        matchTotp(rfcSecret, totpAt(rfcSecret, step + offset), now, null),
      ).toBe(step + offset);
    }
    expect(
      matchTotp(rfcSecret, totpAt(rfcSecret, step - 2), now, null),
    ).toBeNull();
    expect(
      matchTotp(rfcSecret, totpAt(rfcSecret, step + 2), now, null),
    ).toBeNull();
    expect(
      matchTotp(rfcSecret, totpAt(rfcSecret, step), now, BigInt(step)),
    ).toBeNull();
    expect(
      matchTotp(rfcSecret, totpAt(rfcSecret, step), now, BigInt(step - 1)),
    ).toBe(step);
    expect(matchTotp(rfcSecret, '12345', now, null)).toBeNull();
  });

  it('builds a standard otpauth URI', () => {
    expect(otpauthUri(rfcSecret, 'finance.one')).toBe(
      `otpauth://totp/Store%3Afinance.one?secret=${toBase32(rfcSecret)}&issuer=Store&algorithm=SHA1&digits=6&period=30`,
    );
  });
});

describe('staff credential rules', () => {
  it('applies the owner password rules', () => {
    expect(passwordProblem('short-pass1', 'sales.one')).toBe('length');
    expect(passwordProblem('x'.repeat(129), 'sales.one')).toBe('length');
    expect(passwordProblem('Password1234', 'sales.one')).toBe('common');
    expect(passwordProblem('aaaaaaaaaaaaaa', 'sales.one')).toBe('repeated');
    expect(passwordProblem('my-SALES.ONE-secret', 'sales.one')).toBe(
      'login_name',
    );
    expect(passwordProblem('correct horse battery', 'sales.one')).toBeNull();
    expect(passwordProblem('كلمة مرور طويلة جدا', 'sales.one')).toBeNull();
  });

  it('creates 80-bit recovery codes and normalizes their input', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);
    expect(normalizeRecoveryCode(code.toUpperCase().replaceAll('-', ' '))).toBe(
      code.replaceAll('-', ''),
    );
    expect(normalizeRecoveryCode('abcd-efgh')).toBeNull();
    expect(normalizeRecoveryCode('123456')).toBeNull();
    expect(recoveryCodeHash('a', 'x')).not.toEqual(recoveryCodeHash('b', 'x'));
  });
});
