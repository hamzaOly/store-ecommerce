import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FieldCipher, FieldCipherError } from './field-cipher.js';
import {
  KeyringError,
  loadKeyring,
  parseKeyring,
  type Keyring,
} from './keyring.js';
import { OtpHasher } from './otp-hash.js';
import { normalizePhone, PhoneFormatError, PhoneIndex } from './phone.js';

const key = (): string => randomBytes(32).toString('base64');

function ring(active: number, keys: Record<string, string>): Keyring {
  return parseKeyring(JSON.stringify({ active, keys }));
}

describe('keyring', () => {
  it.each([
    ['not json', 'keyring is not valid JSON'],
    [
      JSON.stringify({ keys: {} }),
      'keyring needs a positive active version and keys',
    ],
    [
      JSON.stringify({ active: 0, keys: { 0: key() } }),
      'keyring needs a positive active version and keys',
    ],
    [
      JSON.stringify({
        active: 1,
        keys: { 1: randomBytes(16).toString('base64') },
      }),
      'keyring version 1 is not a 32-byte key',
    ],
    [
      JSON.stringify({ active: 2, keys: { 1: key() } }),
      'keyring has no key for the active version',
    ],
  ])('rejects %j', (text, message) => {
    expect(() => parseKeyring(text)).toThrow(new KeyringError(message));
  });

  it('fails closed on a missing file without exposing a path value', () => {
    expect(() => loadKeyring('/nonexistent/keys.json')).toThrow(
      new KeyringError('keyring file is missing or unreadable'),
    );
  });

  it('loads a valid file and refuses unknown versions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ring-'));
    const file = join(dir, 'keys.json');
    writeFileSync(file, JSON.stringify({ active: 1, keys: { 1: key() } }));
    const k = loadKeyring(file);
    expect(k.active).toBe(1);
    expect(k.key(1)).toHaveLength(32);
    expect(() => k.key(2)).toThrow('unknown key version 2');
  });
});

describe('FieldCipher', () => {
  const cipher = new FieldCipher(ring(1, { 1: key() }));
  const purpose = 'user_phones.phone_ciphertext';

  it('round-trips with a fresh IV and a length above 28 bytes', () => {
    const a = cipher.seal(purpose, '+962790000001');
    const b = cipher.seal(purpose, '+962790000001');
    expect(a.keyVersion).toBe(1);
    expect(a.ciphertext.length).toBeGreaterThan(28);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
    expect(cipher.open(purpose, a)).toBe('+962790000001');
  });

  it.each([0, 12, 30])('rejects a ciphertext with byte %i changed', (at) => {
    const sealed = cipher.seal(purpose, 'Block 1, Street 2');
    const ciphertext = Buffer.from(sealed.ciphertext);
    ciphertext[at] ^= 0x01;
    expect(() => cipher.open(purpose, { ...sealed, ciphertext })).toThrow(
      new FieldCipherError('ciphertext cannot be decrypted'),
    );
  });

  it('binds the ciphertext to its column purpose', () => {
    const sealed = cipher.seal(purpose, '+962790000001');
    expect(() =>
      cipher.open('order_versions.address_ciphertext', sealed),
    ).toThrow(FieldCipherError);
  });

  it('rejects empty plaintext, short ciphertext and unknown versions', () => {
    expect(() => cipher.seal(purpose, '')).toThrow(FieldCipherError);
    expect(() =>
      cipher.open(purpose, { ciphertext: randomBytes(28), keyVersion: 1 }),
    ).toThrow('ciphertext is too short');
    const sealed = cipher.seal(purpose, 'x');
    expect(() => cipher.open(purpose, { ...sealed, keyVersion: 9 })).toThrow(
      FieldCipherError,
    );
  });

  it('decrypts old versions after rotation and seals with the active one', () => {
    const k1 = key();
    const old = new FieldCipher(ring(1, { 1: k1 })).seal(purpose, 'old');
    const rotated = new FieldCipher(ring(2, { 1: k1, 2: key() }));
    expect(rotated.open(purpose, old)).toBe('old');
    expect(rotated.seal(purpose, 'new').keyVersion).toBe(2);
  });

  it('refuses a ciphertext made with another key', () => {
    const other = new FieldCipher(ring(1, { 1: key() }));
    expect(() =>
      other.open(purpose, cipher.seal(purpose, '+962790000001')),
    ).toThrow(FieldCipherError);
  });
});

describe('phone normalization and blind index', () => {
  it.each([
    ['+962 79 000 0001', '+962790000001'],
    ['+962-79-000-0001', '+962790000001'],
    ['+1 (202) 555.0100', '+12025550100'],
  ])('normalizes %j', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    '962790000001',
    '00962790000001',
    '+0123456789',
    '+962',
    '+9627900000123456',
    '+962 79 000 000a',
  ])('refuses %j', (input) => {
    expect(() => normalizePhone(input)).toThrow(PhoneFormatError);
  });

  it('gives one 32-byte index per number and key', () => {
    const k = key();
    const index = new PhoneIndex(ring(1, { 1: k }));
    const a = index.index('+962790000001');
    expect(a.index).toHaveLength(32);
    expect(a.keyVersion).toBe(1);
    expect(index.index('+962790000001').index.equals(a.index)).toBe(true);
    expect(index.index('+962790000002').index.equals(a.index)).toBe(false);
    const other = new PhoneIndex(ring(1, { 1: key() }));
    expect(other.index('+962790000001').index.equals(a.index)).toBe(false);
  });
});

describe('OtpHasher', () => {
  const otp = new OtpHasher(ring(1, { 1: key() }));
  const phone = randomBytes(32);

  it('matches only the same purpose, phone index and code', () => {
    const stored = otp.hash('SIGN_IN', phone, '123456');
    expect(stored).toHaveLength(32);
    expect(otp.matches('SIGN_IN', phone, '123456', stored)).toBe(true);
    expect(otp.matches('SIGN_IN', phone, '123457', stored)).toBe(false);
    expect(otp.matches('PHONE_VERIFY', phone, '123456', stored)).toBe(false);
    expect(otp.matches('SIGN_IN', randomBytes(32), '123456', stored)).toBe(
      false,
    );
    expect(otp.matches('SIGN_IN', phone, '123456', stored.subarray(1))).toBe(
      false,
    );
  });

  it('depends on the key', () => {
    const other = new OtpHasher(ring(1, { 1: key() }));
    expect(
      other
        .hash('SIGN_IN', phone, '123456')
        .equals(otp.hash('SIGN_IN', phone, '123456')),
    ).toBe(false);
  });
});
