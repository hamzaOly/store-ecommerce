import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { FieldCipher } from '../../src/crypto/field-cipher.js';
import { NetworkFingerprint } from '../../src/crypto/network.js';
import { OtpHasher } from '../../src/crypto/otp-hash.js';
import { PhoneIndex } from '../../src/crypto/phone.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import {
  CustomerIdentityService,
  IdentityRefusedError,
} from '../../src/identity/customer-identity.service.js';
import {
  IdTokenError,
  IdTokenVerifier,
  parseJwks,
} from '../../src/identity/id-token.js';
import { IdentityModule } from '../../src/identity/identity.module.js';
import { OtpCodes } from '../../src/identity/otp-code.js';
import { FakeOtpSender } from '../../src/identity/otp-sender.js';
import {
  OtpInvalidError,
  OtpLimitedError,
  OtpService,
} from '../../src/identity/otp.service.js';
import {
  claimsFor,
  signToken,
  TEST_AUDIENCE,
  testKey,
} from '../support/test-tokens.js';

const google = testKey('g1');
const apple = testKey('a1');

describe('customer identity and OTP (db)', () => {
  let migrator: pg.Client;
  let otp: OtpService;
  let fixed: OtpService;
  let identity: CustomerIdentityService;
  let sink: FakeOtpSender;
  let phones: PhoneIndex;
  let networks: NetworkFingerprint;
  let cipher: FieldCipher;
  let close: () => Promise<void>;
  const indexes: Buffer[] = [];
  const fingerprints: Buffer[] = [];
  const users = new Set<string>();

  const newPhone = (): string => {
    const phone = `+96279${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
    indexes.push(phones.index(phone).index);
    return phone;
  };
  const newNetwork = (): string => {
    const address = `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
    fingerprints.push(networks.of(address));
    return address;
  };
  const codeFor = (phone: string): string => {
    const text = sink.lastTo(phone)?.text ?? '';
    return /([0-9]{6})/.exec(text)?.[1] ?? '';
  };
  const challenges = async (phone: string) =>
    (
      await migrator.query<{
        attempt_count: number;
        consumed: boolean;
        valid_seconds: number;
        user_id: string | null;
        code_hash: Buffer;
      }>(
        `SELECT attempt_count, consumed_at IS NOT NULL AS consumed, user_id, code_hash,
                extract(epoch FROM expires_at - created_at)::int AS valid_seconds
           FROM app.otp_challenges WHERE phone_blind_index = $1 ORDER BY created_at, id`,
        [phones.index(phone).index],
      )
    ).rows;
  const backdate = async (
    phone: string,
    minutesAgo: number[],
    attempts = 0,
  ): Promise<void> => {
    const { index } = phones.index(phone);
    for (const m of minutesAgo) {
      await migrator.query(
        `INSERT INTO app.otp_challenges (purpose, phone_blind_index, blind_index_key_version, code_hash, attempt_count, created_at, expires_at)
         VALUES ('SIGN_IN', $1, 1, $2, $3, now() - $4::float8 * interval '1 minute', now() - $4::float8 * interval '1 minute' + interval '5 minutes')`,
        [index, randomBytes(32), attempts, m],
      );
    }
  };
  const age = (phone: string) =>
    migrator.query(
      `UPDATE app.otp_challenges SET created_at = created_at - interval '2 minutes' WHERE phone_blind_index = $1`,
      [phones.index(phone).index],
    );
  const events = async (network: string) =>
    (
      await migrator.query<{ event_type: string; reason: string | null }>(
        `SELECT event_type, details->>'reason' AS reason FROM app.security_events
          WHERE network_fingerprint = $1 ORDER BY occurred_at, id`,
        [networks.of(network)],
      )
    ).rows;
  const signIn = async (phone: string, network: string, spelling = phone) => {
    await identity.requestSignInCode(phone, network, 'en');
    const result = await identity.signInWithPhone({
      phone: spelling,
      code: codeFor(phone),
      network,
      locale: 'en',
    });
    users.add(result.userId);
    return result;
  };
  const social = (
    provider: 'GOOGLE' | 'APPLE',
    subject: string,
    claims: Record<string, unknown> = {},
    nonce = 'n-1',
  ) =>
    identity
      .signInWithSocial({
        provider,
        idToken: signToken(provider === 'GOOGLE' ? google : apple, {
          ...claimsFor(provider, subject, 'n-1'),
          ...claims,
        }),
        nonce,
        network: newNetwork(),
        locale: 'ar',
      })
      .then((r) => {
        users.add(r.userId);
        return r;
      });

  beforeAll(async () => {
    migrator = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_migrator',
      password: readFileSync(
        '/run/secrets/pg_migrator_password',
        'utf8',
      ).trim(),
    });
    await migrator.connect();
    const moduleRef = await Test.createTestingModule({
      imports: [IdentityModule],
    })
      .overrideProvider(IdTokenVerifier)
      .useValue(
        new IdTokenVerifier({
          audiences: TEST_AUDIENCE,
          keys: parseJwks(
            JSON.stringify({
              GOOGLE: { keys: [google.jwk] },
              APPLE: { keys: [apple.jwk] },
            }),
          ),
        }),
      )
      .compile();
    otp = moduleRef.get(OtpService);
    identity = moduleRef.get(CustomerIdentityService);
    sink = moduleRef.get(FakeOtpSender);
    phones = moduleRef.get(PhoneIndex);
    networks = moduleRef.get(NetworkFingerprint);
    cipher = moduleRef.get(FieldCipher);
    fixed = new OtpService(
      moduleRef.get(PrismaService),
      phones,
      moduleRef.get(OtpHasher),
      networks,
      sink,
      new OtpCodes('123456'),
    );
    close = () => moduleRef.get(PrismaService).client.$disconnect();
  });

  afterAll(async () => {
    const owners = await migrator.query<{ user_id: string }>(
      `SELECT user_id FROM app.user_phones WHERE phone_blind_index = ANY($1)
       UNION SELECT user_id FROM app.otp_challenges WHERE phone_blind_index = ANY($1) AND user_id IS NOT NULL`,
      [indexes],
    );
    const ids = [...users, ...owners.rows.map((r) => r.user_id)];
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1) OR network_fingerprint = ANY($2)',
      [ids, fingerprints],
    );
    await migrator.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.otp_challenges WHERE phone_blind_index = ANY($1) OR user_id = ANY($2)',
      [indexes, ids],
    );
    await migrator.query(
      'DELETE FROM app.user_phones WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.external_identities WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [ids]);
    await migrator.end();
    await close();
  });

  describe('sending codes', () => {
    it('stores a keyed hash with a 5-minute database expiry and sends 6 digits without a link', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await otp.request({ purpose: 'SIGN_IN', phone, network, locale: 'ar' });
      const [row] = await challenges(phone);
      expect(row.valid_seconds).toBe(300);
      expect(row.attempt_count).toBe(0);
      expect(row.code_hash).toHaveLength(32);
      const text = sink.lastTo(phone)?.text ?? '';
      expect(codeFor(phone)).toMatch(/^[0-9]{6}$/);
      expect(text).not.toMatch(/https?:|www\.|\//);
      expect(row.code_hash.includes(Buffer.from(codeFor(phone)))).toBe(false);
      expect(await events(network)).toEqual([
        { event_type: 'auth.otp_sent', reason: 'sign_in' },
      ]);
    });

    it('refuses a second code within 60 seconds', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await otp.request({ purpose: 'SIGN_IN', phone, network, locale: 'en' });
      await expect(
        otp.request({
          purpose: 'PHONE_VERIFY',
          phone,
          network,
          locale: 'en',
          userId: null,
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect(await challenges(phone)).toHaveLength(1);
      expect((await events(network)).at(-1)).toEqual({
        event_type: 'auth.otp_limited',
        reason: 'spacing',
      });
    });

    it('refuses a code 30 seconds after the last one and allows it after 60 seconds', async () => {
      const recent = newPhone();
      const network = newNetwork();
      await backdate(recent, [0.5]);
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: recent,
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(network)).at(-1)?.reason).toBe('spacing');
      const older = newPhone();
      await backdate(older, [1.1]);
      await otp.request({
        purpose: 'SIGN_IN',
        phone: older,
        network: newNetwork(),
        locale: 'en',
      });
    });

    it('allows 5 codes per hour and refuses the sixth', async () => {
      const allowed = newPhone();
      await backdate(allowed, [2, 10, 20, 50]);
      await otp.request({
        purpose: 'SIGN_IN',
        phone: allowed,
        network: newNetwork(),
        locale: 'en',
      });
      const refused = newPhone();
      const network = newNetwork();
      await backdate(refused, [2, 10, 20, 30, 50]);
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: refused,
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(network)).at(-1)?.reason).toBe('number_hour');
    });

    it('allows 10 codes per day and refuses the eleventh', async () => {
      const day = Array.from({ length: 9 }, (_, i) => 70 + i * 120);
      const allowed = newPhone();
      await backdate(allowed, day);
      await otp.request({
        purpose: 'SIGN_IN',
        phone: allowed,
        network: newNetwork(),
        locale: 'en',
      });
      const refused = newPhone();
      const network = newNetwork();
      await backdate(refused, [...day, 1400]);
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: refused,
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(network)).at(-1)?.reason).toBe('number_day');
    });

    it('allows 20 codes per network address per hour and refuses the next', async () => {
      const network = newNetwork();
      for (let i = 0; i < 20; i += 1) {
        await otp.request({
          purpose: 'SIGN_IN',
          phone: newPhone(),
          network,
          locale: 'en',
        });
      }
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: newPhone(),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(network)).at(-1)?.reason).toBe('network_hour');
      await otp.request({
        purpose: 'SIGN_IN',
        phone: newPhone(),
        network: `::ffff:${newNetwork()}`,
        locale: 'en',
      });
    });

    it('pauses a number for 15 minutes after 3 failed codes within an hour', async () => {
      const paused = newPhone();
      const network = newNetwork();
      await backdate(paused, [6, 12, 25], 5);
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: paused,
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(network)).at(-1)?.reason).toBe('paused');
      const late = newPhone();
      const lateNetwork = newNetwork();
      await backdate(late, [15, 20, 30], 5);
      await expect(
        otp.request({
          purpose: 'SIGN_IN',
          phone: late,
          network: lateNetwork,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      expect((await events(lateNetwork)).at(-1)?.reason).toBe('paused');
      const over = newPhone();
      await backdate(over, [40, 45, 50], 5);
      await otp.request({
        purpose: 'SIGN_IN',
        phone: over,
        network: newNetwork(),
        locale: 'en',
      });
      const two = newPhone();
      await backdate(two, [6, 12], 5);
      await otp.request({
        purpose: 'SIGN_IN',
        phone: two,
        network: newNetwork(),
        locale: 'en',
      });
    });

    it('invalidates the still-usable code when a new one is sent', async () => {
      const phone = newPhone();
      await backdate(phone, [2]);
      await otp.request({
        purpose: 'SIGN_IN',
        phone,
        network: newNetwork(),
        locale: 'en',
      });
      const rows = await challenges(phone);
      expect(rows.map((r) => r.consumed)).toEqual([true, false]);
    });
  });

  describe('checking codes', () => {
    it('counts every wrong code, commits the count and stops at 5 attempts', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestSignInCode(phone, network, 'en');
      const code = codeFor(phone);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 1; i <= 5; i += 1) {
        await expect(
          identity.signInWithPhone({
            phone,
            code: wrong,
            network,
            locale: 'en',
          }),
        ).rejects.toBeInstanceOf(OtpInvalidError);
        expect((await challenges(phone))[0].attempt_count).toBe(i);
      }
      await expect(
        identity.signInWithPhone({ phone, code, network, locale: 'en' }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      expect((await events(network)).map((e) => e.event_type)).toEqual([
        'auth.otp_sent',
        'auth.otp_failed',
        'auth.otp_failed',
        'auth.otp_failed',
        'auth.otp_failed',
        'auth.otp_exhausted',
        'auth.otp_failed',
      ]);
    });

    it('never allows more than 5 attempts under concurrent guesses', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestSignInCode(phone, network, 'en');
      const wrong = codeFor(phone) === '000000' ? '111111' : '000000';
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          identity.signInWithPhone({
            phone,
            code: wrong,
            network,
            locale: 'en',
          }),
        ),
      );
      expect(
        results.every(
          (r) => r.status === 'rejected' && r.reason instanceof OtpInvalidError,
        ),
      ).toBe(true);
      expect((await challenges(phone))[0].attempt_count).toBe(5);
    });

    it('refuses an expired code and a malformed code', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestSignInCode(phone, network, 'en');
      await migrator.query(
        `UPDATE app.otp_challenges SET created_at = now() - interval '10 minutes', expires_at = now() - interval '5 minutes' WHERE phone_blind_index = $1`,
        [phones.index(phone).index],
      );
      await expect(
        identity.signInWithPhone({
          phone,
          code: codeFor(phone),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      await expect(
        identity.signInWithPhone({
          phone,
          code: '12345',
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      expect((await challenges(phone))[0].attempt_count).toBe(0);
    });
  });

  describe('fixed local code', () => {
    const request = (phone: string, network: string) => ({
      purpose: 'SIGN_IN' as const,
      phone,
      network,
      locale: 'en' as const,
    });
    const check = (phone: string, network: string, code: string) =>
      fixed.verify({ purpose: 'SIGN_IN', phone, code, network }, () =>
        Promise.resolve(true),
      );

    it('sends the fixed code and accepts it once', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await fixed.request(request(phone, network));
      expect(codeFor(phone)).toBe('123456');
      expect(await check(phone, network, '123456')).toEqual({
        ok: true,
        value: true,
      });
      expect(await check(phone, network, '123456')).toEqual({ ok: false });
    });

    it('keeps spacing, attempt counting and expiry', async () => {
      const phone = newPhone();
      const network = newNetwork();
      await fixed.request(request(phone, network));
      await expect(
        fixed.request(request(phone, network)),
      ).rejects.toBeInstanceOf(OtpLimitedError);
      for (let i = 1; i <= 5; i += 1) {
        expect(await check(phone, network, '654321')).toEqual({ ok: false });
        expect((await challenges(phone))[0].attempt_count).toBe(i);
      }
      expect(await check(phone, network, '123456')).toEqual({ ok: false });
      const other = newPhone();
      await fixed.request(request(other, network));
      await migrator.query(
        `UPDATE app.otp_challenges SET created_at = now() - interval '10 minutes', expires_at = now() - interval '5 minutes' WHERE phone_blind_index = $1`,
        [phones.index(other).index],
      );
      expect(await check(other, network, '123456')).toEqual({ ok: false });
    });
  });

  describe('phone sign-in', () => {
    it('creates one customer with an encrypted verified phone and finds it again', async () => {
      const phone = newPhone();
      const network = newNetwork();
      const first = await signIn(phone, network);
      expect(first.created).toBe(true);
      const { rows } = await migrator.query<{
        kind: string;
        locale: string;
        phone_ciphertext: Buffer;
        encryption_key_version: number;
        verified: boolean;
      }>(
        `SELECT u.kind, u.locale, p.phone_ciphertext, p.encryption_key_version, p.verified_at IS NOT NULL AS verified
           FROM app.users u JOIN app.user_phones p ON p.user_id = u.id WHERE u.id = $1`,
        [first.userId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: 'CUSTOMER',
        locale: 'en',
        verified: true,
      });
      expect(
        cipher.open('user_phones.phone_ciphertext', {
          ciphertext: rows[0].phone_ciphertext,
          keyVersion: rows[0].encryption_key_version,
        }),
      ).toBe(phone);
      await expect(
        identity.signInWithPhone({
          phone,
          code: codeFor(phone),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      await age(phone);
      const spaced = `${phone.slice(0, 4)} ${phone.slice(4, 8)}-${phone.slice(8)}`;
      const again = await signIn(phone, network, spaced);
      expect(again).toEqual({ userId: first.userId, created: false });
    });

    it('refuses a disabled customer and a staff account but keeps the code consumed', async () => {
      const phone = newPhone();
      const network = newNetwork();
      const { userId } = await signIn(phone, network);
      await migrator.query(
        `UPDATE app.users SET status = 'DISABLED' WHERE id = $1`,
        [userId],
      );
      await age(phone);
      await identity.requestSignInCode(phone, network, 'en');
      await expect(
        identity.signInWithPhone({
          phone,
          code: codeFor(phone),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(IdentityRefusedError);
      expect((await challenges(phone)).at(-1)?.consumed).toBe(true);

      const staffPhone = newPhone();
      const staff = await migrator.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      );
      users.add(staff.rows[0].id);
      const sealed = cipher.seal('user_phones.phone_ciphertext', staffPhone);
      await migrator.query(
        `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at)
         VALUES ($1, $2, $3, $4, 1, now())`,
        [
          staff.rows[0].id,
          sealed.ciphertext,
          sealed.keyVersion,
          phones.index(staffPhone).index,
        ],
      );
      await identity.requestSignInCode(staffPhone, network, 'en');
      await expect(
        identity.signInWithPhone({
          phone: staffPhone,
          code: codeFor(staffPhone),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(IdentityRefusedError);
      expect(
        (await events(network)).filter(
          (e) => e.event_type === 'auth.sign_in_refused',
        ),
      ).toHaveLength(2);
    });
  });

  describe('Google and Apple sign-in', () => {
    it('creates one customer per identity and maps both Google issuers to it', async () => {
      const subject = `g-${randomBytes(6).toString('hex')}`;
      const first = await social('GOOGLE', subject);
      expect(first.created).toBe(true);
      expect(await social('GOOGLE', subject)).toEqual({
        userId: first.userId,
        created: false,
      });
      expect(
        await social('GOOGLE', subject, { iss: 'accounts.google.com' }),
      ).toEqual({
        userId: first.userId,
        created: false,
      });
      const viaApple = await social('APPLE', subject);
      expect(viaApple.userId).not.toBe(first.userId);
      const { rows } = await migrator.query<{
        issuer: string;
        provider: string;
        locale: string;
      }>(
        `SELECT e.issuer, e.provider, u.locale FROM app.external_identities e JOIN app.users u ON u.id = e.user_id
          WHERE e.subject = $1 ORDER BY e.provider::text`,
        [subject],
      );
      expect(rows).toEqual([
        {
          issuer: 'https://appleid.apple.com',
          provider: 'APPLE',
          locale: 'ar',
        },
        {
          issuer: 'https://accounts.google.com',
          provider: 'GOOGLE',
          locale: 'ar',
        },
      ]);
    });

    it('creates one account when the same new identity signs in twice at once', async () => {
      const subject = `g-${randomBytes(6).toString('hex')}`;
      const [a, b] = await Promise.all([
        social('GOOGLE', subject),
        social('GOOGLE', subject),
      ]);
      expect(a.userId).toBe(b.userId);
      expect(a.created !== b.created).toBe(true);
    });

    it('refuses an unlinked identity, a disabled account and a bad token without creating users', async () => {
      const subject = `g-${randomBytes(6).toString('hex')}`;
      const { userId } = await social('GOOGLE', subject);
      await migrator.query(
        `UPDATE app.external_identities SET status = 'UNLINKED' WHERE user_id = $1`,
        [userId],
      );
      await expect(social('GOOGLE', subject)).rejects.toBeInstanceOf(
        IdentityRefusedError,
      );
      const other = `a-${randomBytes(6).toString('hex')}`;
      const apple = await social('APPLE', other);
      await migrator.query(
        `UPDATE app.users SET status = 'DISABLED' WHERE id = $1`,
        [apple.userId],
      );
      await expect(social('APPLE', other)).rejects.toBeInstanceOf(
        IdentityRefusedError,
      );
      const fresh = `g-${randomBytes(6).toString('hex')}`;
      await expect(
        social('GOOGLE', fresh, {}, 'wrong-nonce'),
      ).rejects.toBeInstanceOf(IdTokenError);
      await expect(
        social('GOOGLE', fresh, { aud: 'other' }),
      ).rejects.toBeInstanceOf(IdTokenError);
      const { rows } = await migrator.query(
        'SELECT 1 FROM app.external_identities WHERE subject = $1',
        [fresh],
      );
      expect(rows).toHaveLength(0);
    });
  });

  describe('phone verification for a signed-in customer', () => {
    it('adds a verified phone to a Google customer and refuses a second number', async () => {
      const { userId } = await social(
        'GOOGLE',
        `g-${randomBytes(6).toString('hex')}`,
      );
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestPhoneVerifyCode({
        userId,
        phone,
        network,
        locale: 'ar',
      });
      expect((await challenges(phone))[0].user_id).toBe(userId);
      await identity.verifyPhone({
        userId,
        phone,
        code: codeFor(phone),
        network,
      });
      const { rows } = await migrator.query(
        'SELECT 1 FROM app.user_phones WHERE user_id = $1 AND verified_at IS NOT NULL',
        [userId],
      );
      expect(rows).toHaveLength(1);
      await expect(
        identity.requestPhoneVerifyCode({
          userId,
          phone: newPhone(),
          network,
          locale: 'ar',
        }),
      ).rejects.toBeInstanceOf(IdentityRefusedError);
    });

    it('binds a verification code to its user', async () => {
      const a = await social('GOOGLE', `g-${randomBytes(6).toString('hex')}`);
      const b = await social('GOOGLE', `g-${randomBytes(6).toString('hex')}`);
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestPhoneVerifyCode({
        userId: a.userId,
        phone,
        network,
        locale: 'en',
      });
      await expect(
        identity.verifyPhone({
          userId: b.userId,
          phone,
          code: codeFor(phone),
          network,
        }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      await expect(
        identity.signInWithPhone({
          phone,
          code: codeFor(phone),
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(OtpInvalidError);
      expect((await challenges(phone))[0].attempt_count).toBe(0);
    });

    it('refuses a number another account verified in the meantime', async () => {
      const { userId } = await social(
        'APPLE',
        `a-${randomBytes(6).toString('hex')}`,
      );
      const phone = newPhone();
      const network = newNetwork();
      await identity.requestPhoneVerifyCode({
        userId,
        phone,
        network,
        locale: 'en',
      });
      const code = codeFor(phone);
      await age(phone);
      const other = await signIn(phone, newNetwork());
      expect(other.created).toBe(true);
      await expect(
        identity.verifyPhone({ userId, phone, code, network }),
      ).rejects.toBeInstanceOf(IdentityRefusedError);
      expect((await events(network)).at(-1)).toEqual({
        event_type: 'auth.phone_conflict',
        reason: 'phone_conflict',
      });
      await expect(
        identity.requestPhoneVerifyCode({
          userId,
          phone,
          network,
          locale: 'en',
        }),
      ).rejects.toBeInstanceOf(IdentityRefusedError);
    });
  });

  it('keeps phone numbers, codes and tokens out of security events', async () => {
    const { rows } = await migrator.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM app.security_events WHERE network_fingerprint = ANY($1)`,
      [fingerprints],
    );
    expect(rows.length).toBeGreaterThan(40);
    for (const { details } of rows) {
      expect(Object.keys(details).every((k) => k === 'reason')).toBe(true);
      expect(JSON.stringify(details)).not.toMatch(/[0-9]{4}/);
    }
  });
});
