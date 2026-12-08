import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { issueInvite } from '../../scripts/staff-invite.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { SessionService } from '../../src/auth/session.service.js';
import {
  StaffAuthService,
  StaffClock,
} from '../../src/staff/staff-auth.service.js';
import { fromBase32, totpAt } from '../../src/staff/totp.js';
import {
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
} from '../../src/ratelimit/rate-limits.js';
import {
  MemoryRateLimitStore,
  RELAXED_LIMITS,
} from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const COOKIE = '__Host-store_staff';
const PASSWORD = 'correct horse battery 42';

class FakeClock extends StaffClock {
  now = Math.floor(Date.now() / 1000);
  nowSeconds(): number {
    return this.now;
  }
  tick(): void {
    this.now += 30;
  }
}

type Staff = { userId: string; login: string; secret: Buffer; codes: string[] };

describe('staff sign-in, MFA and recovery over HTTP (db)', () => {
  let app: INestApplication<App>;
  let migrator: pg.Client;
  let staffAuth: StaffAuthService;
  let sessions: SessionService;
  const clock = new FakeClock();
  const users: string[] = [];
  const roles: string[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const t = randomBytes(3).toString('hex');

  const post = (path: string, body: object = {}, cookie?: string) => {
    const req = request(app.getHttpServer())
      .post(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };
  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path);
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req;
  };
  const code = (secret: Buffer) => totpAt(secret, Math.floor(clock.now / 30));
  const sessionCookie = (res: request.Response) => {
    const line = (
      (res.headers['set-cookie'] as unknown as string[]) ?? []
    ).find((l) => l.startsWith(`${COOKIE}=`));
    return { line: line ?? '', cookie: (line ?? '').split(';')[0] };
  };

  const enroll = async (token: string, login: string): Promise<Staff> => {
    const started = await post('/staff/invites/start', { token }).expect(200);
    const secret = fromBase32(started.body.secret);
    const done = await post('/staff/invites/complete', {
      token,
      password: PASSWORD,
      code: code(secret),
    }).expect(200);
    clock.tick();
    const { rows } = await migrator.query<{ user_id: string }>(
      'SELECT user_id FROM app.staff_accounts WHERE login_name = $1',
      [login],
    );
    return {
      userId: rows[0].user_id,
      login,
      secret,
      codes: done.body.recoveryCodes,
    };
  };
  const signIn = async (staff: Staff, second?: string) => {
    const res = await post('/staff/auth/sign-in', {
      login: staff.login,
      password: PASSWORD,
      code: second ?? code(staff.secret),
    });
    clock.tick();
    return res;
  };
  const signedIn = async (staff: Staff) => {
    const res = await signIn(staff);
    expect(res.status).toBe(200);
    return sessionCookie(res).cookie;
  };
  const breakGlass = async (login: string) => {
    const invite = await issueInvite(migrator, login);
    users.push(invite.userId);
    return invite;
  };
  const storeOwner = async (login: string): Promise<Staff> => {
    const invite = await breakGlass(login);
    const role = await migrator.query<{ id: string }>(
      `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
      [`own_${randomBytes(4).toString('hex')}`],
    );
    roles.push(role.rows[0].id);
    const founder = await migrator.query<{ id: string }>(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    users.push(founder.rows[0].id);
    await migrator.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [invite.userId, role.rows[0].id, founder.rows[0].id],
    );
    return enroll(invite.token, login);
  };
  const events = async (userId: string) =>
    (
      await migrator.query<{ event_type: string; reason: string | null }>(
        `SELECT event_type, details->>'reason' AS reason FROM app.security_events
          WHERE subject_user_id = $1 ORDER BY occurred_at, id`,
        [userId],
      )
    ).rows;
  const pastFailures = async (userId: string, minutesAgo: number[]) => {
    await migrator.query('BEGIN');
    try {
      await migrator.query(
        'ALTER TABLE app.security_events DISABLE TRIGGER security_events_before_insert',
      );
      for (const m of minutesAgo) {
        await migrator.query(
          `INSERT INTO app.security_events (event_type, severity, subject_user_id, correlation_id, details, occurred_at)
           VALUES ('staff.sign_in_failed', 'WARNING', $1, gen_random_uuid(), '{"reason":"password"}', now() - make_interval(mins => $2))`,
          [userId, m],
        );
      }
      await migrator.query(
        'ALTER TABLE app.security_events ENABLE TRIGGER security_events_before_insert',
      );
      await migrator.query('COMMIT');
    } catch (error) {
      await migrator.query('ROLLBACK');
      throw error;
    }
  };

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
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
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(RELAXED_LIMITS)
      .overrideProvider(StaffClock)
      .useValue(clock)
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest as unknown as INestApplication<App>;
    staffAuth = moduleRef.get(StaffAuthService);
    sessions = moduleRef.get(SessionService);
  });

  afterAll(async () => {
    const created = await migrator.query<{ user_id: string }>(
      'SELECT user_id FROM app.staff_accounts WHERE created_by = ANY($1)',
      [users],
    );
    const ids = [...new Set([...users, ...created.rows.map((r) => r.user_id)])];
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.staff_recovery_codes WHERE credential_id IN (SELECT id FROM app.staff_credentials WHERE user_id = ANY($1))',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.staff_invites WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
      roles,
    ]);
    await migrator.query('DELETE FROM app.roles WHERE id = ANY($1)', [roles]);
    await migrator.query(
      'DELETE FROM app.staff_accounts WHERE user_id = ANY($1)',
      [ids],
    );
    await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [ids]);
    await migrator.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('bootstraps through store_migrator, enrolls with TOTP and signs in with a strict cookie', async () => {
    const login = `boot.${t}`;
    const invite = await breakGlass(login);
    expect(invite.created).toBe(true);
    expect(invite.expiresAt.getTime() - Date.now()).toBeGreaterThan(
      23.9 * 3600 * 1000,
    );
    const started = await post('/staff/invites/start', {
      token: invite.token,
    }).expect(200);
    expect(started.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(started.body.uri).toContain(
      `otpauth://totp/Store%3A${login}?secret=${started.body.secret}`,
    );
    const stored = await migrator.query<{ totp_ciphertext: Buffer }>(
      'SELECT totp_ciphertext FROM app.staff_invites WHERE user_id = $1 AND used_at IS NULL',
      [invite.userId],
    );
    expect(
      stored.rows[0].totp_ciphertext.includes(Buffer.from(started.body.secret)),
    ).toBe(false);
    const secret = fromBase32(started.body.secret);
    const done = await post('/staff/invites/complete', {
      token: invite.token,
      password: PASSWORD,
      code: code(secret),
    }).expect(200);
    clock.tick();
    expect(done.body.recoveryCodes).toHaveLength(10);
    expect(new Set(done.body.recoveryCodes).size).toBe(10);
    const cred = await migrator.query<{
      password_hash: string;
      last: string;
      codes: number;
    }>(
      `SELECT c.password_hash, c.totp_last_step::text AS last,
              (SELECT count(*)::int FROM app.staff_recovery_codes r WHERE r.credential_id = c.id) AS codes
         FROM app.staff_credentials c WHERE c.user_id = $1 AND c.revoked_at IS NULL`,
      [invite.userId],
    );
    expect(cred.rows[0].password_hash).toMatch(
      /^\$argon2id\$v=19\$m=65536,t=3,p=4\$/,
    );
    expect(cred.rows[0].password_hash).not.toContain(PASSWORD);
    expect(cred.rows[0].codes).toBe(10);
    expect(Number(cred.rows[0].last)).toBe(Math.floor((clock.now - 30) / 30));
    await post('/staff/invites/start', { token: invite.token })
      .expect(401)
      .expect({ error: 'invalid_invite' });

    const staff = {
      userId: invite.userId,
      login,
      secret,
      codes: done.body.recoveryCodes,
    };
    const res = await signIn(staff);
    expect(res.status).toBe(200);
    const { line, cookie } = sessionCookie(res);
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Secure');
    expect(line).toContain('SameSite=Strict');
    expect(line).toContain('Path=/');
    expect(line).not.toContain('Domain');
    const maxAge = Number(/Max-Age=(\d+)/.exec(line)?.[1]);
    expect(Math.abs(maxAge - 8 * 3600)).toBeLessThan(5);
    await get('/staff/auth/session', cookie)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({
          audience: 'STAFF',
          authStrength: 'PASSWORD_AND_TOTP',
          mfaFresh: true,
        });
      });
    await get(
      '/auth/session',
      `__Host-store_session=${cookie.split('=')[1]}`,
    ).expect(401);
    expect((await events(invite.userId)).map((e) => e.event_type)).toEqual([
      'staff.break_glass_invite',
      'staff.enrolled',
      'staff.signed_in',
      'session.created',
    ]);
  });

  it('refuses bad invite steps and weak passwords without using the invite', async () => {
    const login = `inv.${t}`;
    const invite = await breakGlass(login);
    await post('/staff/invites/complete', {
      token: invite.token,
      password: PASSWORD,
      code: '123456',
    })
      .expect(401)
      .expect({ error: 'invalid_invite' });
    const started = await post('/staff/invites/start', {
      token: invite.token,
    }).expect(200);
    const secret = fromBase32(started.body.secret);
    const wrong = code(secret) === '000000' ? '111111' : '000000';
    await post('/staff/invites/complete', {
      token: invite.token,
      password: PASSWORD,
      code: wrong,
    })
      .expect(401)
      .expect({ error: 'invalid_code' });
    for (const [password, reason] of [
      ['short-pass1', 'length'],
      ['password1234', 'common'],
      ['zzzzzzzzzzzzzz', 'repeated'],
      [`my ${login} password`, 'login_name'],
    ]) {
      await post('/staff/invites/complete', {
        token: invite.token,
        password,
        code: code(secret),
      })
        .expect(400)
        .expect({ error: 'weak_password', reason });
    }
    await post('/staff/invites/start', {
      token: randomBytes(32).toString('base64url'),
    }).expect(401);
    await enroll(invite.token, login);
  });

  it('gives one generic failure for every wrong sign-in and refuses a replayed TOTP code', async () => {
    const staff = await enroll(
      (await breakGlass(`gen.${t}`)).token,
      `gen.${t}`,
    );
    const wrong = { error: 'sign_in_failed' };
    await post('/staff/auth/sign-in', {
      login: staff.login,
      password: 'wrong password 1',
      code: code(staff.secret),
    })
      .expect(401)
      .expect(wrong);
    await post('/staff/auth/sign-in', {
      login: staff.login,
      password: PASSWORD,
      code: '000000' === code(staff.secret) ? '111111' : '000000',
    })
      .expect(401)
      .expect(wrong);
    await post('/staff/auth/sign-in', {
      login: `nobody.${t}`,
      password: PASSWORD,
      code: code(staff.secret),
    })
      .expect(401)
      .expect(wrong);
    await post('/staff/auth/sign-in', {
      login: 'NOT A LOGIN',
      password: PASSWORD,
      code: '123456',
    })
      .expect(401)
      .expect(wrong);
    const current = code(staff.secret);
    await post('/staff/auth/sign-in', {
      login: staff.login,
      password: PASSWORD,
      code: current,
    }).expect(200);
    await post('/staff/auth/sign-in', {
      login: staff.login,
      password: PASSWORD,
      code: current,
    })
      .expect(401)
      .expect(wrong);
    clock.tick();
    expect(
      (await events(staff.userId))
        .filter((e) => e.event_type === 'staff.sign_in_failed')
        .map((e) => e.reason),
    ).toEqual(['password', 'second_factor', 'second_factor']);
  });

  it('accepts a TOTP code once when two sign-ins race with it', async () => {
    const staff = await enroll(
      (await breakGlass(`race.${t}`)).token,
      `race.${t}`,
    );
    const current = code(staff.secret);
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        post('/staff/auth/sign-in', {
          login: staff.login,
          password: PASSWORD,
          code: current,
        }),
      ),
    );
    clock.tick();
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 401, 401,
    ]);
  });

  it('accepts each recovery code once and never for step-up', async () => {
    const staff = await enroll(
      (await breakGlass(`rec.${t}`)).token,
      `rec.${t}`,
    );
    const recovery = staff.codes[0].toUpperCase().replaceAll('-', ' ');
    const res = await signIn(staff, recovery);
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res).cookie;
    expect((await signIn(staff, staff.codes[0])).status).toBe(401);
    await post(
      '/staff/auth/step-up',
      { code: staff.codes[1].slice(0, 6) },
      cookie,
    ).expect(401);
    await post('/staff/auth/step-up', { code: staff.codes[1] }, cookie).expect(
      400,
    );
    const principal = await sessions.authenticate(
      cookie.split('=')[1],
      'STAFF',
    );
    expect(principal).not.toBeNull();
    if (principal !== null) {
      expect(
        await staffAuth.stepUp(principal, staff.codes[1], '127.0.0.1'),
      ).toBe(false);
    }
    const used = await migrator.query<{ used: number }>(
      `SELECT count(*)::int AS used FROM app.staff_recovery_codes r JOIN app.staff_credentials c ON c.id = r.credential_id
        WHERE c.user_id = $1 AND r.used_at IS NOT NULL`,
      [staff.userId],
    );
    expect(used.rows[0].used).toBe(1);
  });

  it('pauses sign-in for 15 minutes after 5 failures within 15 minutes', async () => {
    const staff = await enroll(
      (await breakGlass(`pause.${t}`)).token,
      `pause.${t}`,
    );
    for (let i = 0; i < 5; i += 1) {
      await post('/staff/auth/sign-in', {
        login: staff.login,
        password: `wrong password ${i}`,
        code: code(staff.secret),
      }).expect(401);
    }
    expect((await signIn(staff)).status).toBe(401);
    expect((await signIn(staff)).status).toBe(401);
    const types = (await events(staff.userId)).map((e) => e.event_type);
    expect(types.filter((e) => e === 'staff.sign_in_failed')).toHaveLength(5);
    expect(types.filter((e) => e === 'staff.sign_in_paused')).toHaveLength(2);

    const late = await enroll(
      (await breakGlass(`late.${t}`)).token,
      `late.${t}`,
    );
    await pastFailures(late.userId, [20, 19, 18, 17, 16]);
    expect((await signIn(late)).status).toBe(200);

    const recent = await enroll(
      (await breakGlass(`recent.${t}`)).token,
      `recent.${t}`,
    );
    await pastFailures(recent.userId, [14, 13, 12, 11, 10]);
    expect((await signIn(recent)).status).toBe(401);

    const spread = await enroll(
      (await breakGlass(`spread.${t}`)).token,
      `spread.${t}`,
    );
    await pastFailures(spread.userId, [24, 18, 12, 8, 4]);
    expect((await signIn(spread)).status).toBe(200);
  }, 30_000);

  it('requires a TOTP step-up within 15 minutes to manage accounts', async () => {
    const owner = await storeOwner(`own.${t}`);
    const token = randomBytes(32).toString('base64url');
    await migrator.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, mfa_at, expires_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() - interval '20 minutes', now() - interval '16 minutes', now() + interval '1 hour')`,
      [owner.userId, createHash('sha256').update(token).digest()],
    );
    const stale = `${COOKIE}=${token}`;
    await get('/staff/auth/session', stale)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({
          audience: 'STAFF',
          authStrength: 'PASSWORD_AND_TOTP',
          mfaFresh: false,
        });
      });
    await post(
      '/staff/accounts',
      { loginName: `new.${t}`, locale: 'ar' },
      stale,
    )
      .expect(403)
      .expect({ error: 'step_up_required' });
    const wrong = code(owner.secret) === '000000' ? '111111' : '000000';
    await post('/staff/auth/step-up', { code: wrong }, stale)
      .expect(401)
      .expect({ error: 'invalid_code' });
    await post(
      '/staff/auth/step-up',
      { code: code(owner.secret) },
      stale,
    ).expect(200);
    const marked = await migrator.query<{ len: number | null }>(
      `SELECT octet_length(mfa_network_fingerprint) AS len FROM app.user_sessions WHERE token_hash = $1`,
      [createHash('sha256').update(token).digest()],
    );
    expect(marked.rows[0].len).toBe(32);
    clock.tick();
    await get('/staff/auth/session', stale)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({
          audience: 'STAFF',
          authStrength: 'PASSWORD_AND_TOTP',
          mfaFresh: true,
        });
      });
    const created = await post(
      '/staff/accounts',
      { loginName: `new.${t}`, locale: 'ar' },
      stale,
    ).expect(201);
    expect(created.body.inviteToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(
      (await events(owner.userId))
        .filter((e) => e.event_type === 'staff.sign_in_failed')
        .map((e) => e.reason),
    ).toEqual(['step_up']);
  });

  it('lets only a Store Owner create and reset accounts, never their own', async () => {
    const owner = await storeOwner(`boss.${t}`);
    const ownerCookie = await signedIn(owner);
    const created = await post(
      '/staff/accounts',
      { loginName: `sales.${t}`, locale: 'en' },
      ownerCookie,
    ).expect(201);
    await post(
      '/staff/accounts',
      { loginName: `sales.${t}`, locale: 'en' },
      ownerCookie,
    )
      .expect(409)
      .expect({ error: 'login_name_taken' });
    await post(
      '/staff/accounts',
      { loginName: 'Bad Name', locale: 'en' },
      ownerCookie,
    ).expect(400);
    const sales = await enroll(created.body.inviteToken, `sales.${t}`);
    const salesCookie = await signedIn(sales);

    const before = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users WHERE kind = 'STAFF'`,
    );
    await post(
      '/staff/accounts',
      { loginName: `rogue.${t}`, locale: 'en' },
      salesCookie,
    )
      .expect(403)
      .expect({ error: 'forbidden' });
    const after = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users WHERE kind = 'STAFF'`,
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
    await post(`/staff/accounts/${owner.userId}/reset`, {}, salesCookie).expect(
      403,
    );
    await post(`/staff/accounts/${owner.userId}/reset`, {}, ownerCookie)
      .expect(403)
      .expect({ error: 'forbidden' });
    await post(
      `/staff/accounts/${randomBytes(16)
        .toString('hex')
        .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5')}/reset`,
      {},
      ownerCookie,
    ).expect(404);

    const reset = await post(
      `/staff/accounts/${sales.userId}/reset`,
      {},
      ownerCookie,
    ).expect(200);
    await get('/staff/auth/session', salesCookie).expect(401);
    expect((await signIn(sales)).status).toBe(401);
    await post('/staff/invites/start', {
      token: created.body.inviteToken,
    }).expect(401);
    const again = await enroll(reset.body.inviteToken, `sales.${t}`);
    expect((await signIn(again)).status).toBe(200);
    expect((await events(sales.userId)).map((e) => e.event_type)).toContain(
      'staff.credential_reset',
    );
  });

  it('signs out, lists own sessions and refuses a disabled staff member', async () => {
    const staff = await enroll(
      (await breakGlass(`list.${t}`)).token,
      `list.${t}`,
    );
    const first = await signedIn(staff);
    const second = await signedIn(staff);
    const listed = await get('/staff/auth/sessions', first).expect(200);
    expect(listed.body).toHaveLength(2);
    const otherId = listed.body.find(
      (s: { current: boolean }) => !s.current,
    ).id;
    await post(`/staff/auth/sessions/${otherId}/revoke`, {}, first).expect(204);
    await get('/staff/auth/session', second).expect(401);
    await post('/staff/auth/sign-out', {}, first).expect(204);
    await get('/staff/auth/session', first).expect(401);
    const third = await signedIn(staff);
    await migrator.query(
      `UPDATE app.users SET status = 'DISABLED' WHERE id = $1`,
      [staff.userId],
    );
    await get('/staff/auth/session', third).expect(401);
    expect((await signIn(staff)).status).toBe(401);
  });

  it('keeps passwords, codes and tokens out of security events', async () => {
    const { rows } = await migrator.query<{ details: Record<string, unknown> }>(
      'SELECT details FROM app.security_events WHERE subject_user_id = ANY($1)',
      [users],
    );
    expect(rows.length).toBeGreaterThan(20);
    for (const { details } of rows) {
      expect(Object.keys(details).every((k) => k === 'reason')).toBe(true);
      expect(JSON.stringify(details)).not.toMatch(/[0-9]{6}|horse/);
    }
  });

  it('keeps the old credential until it is revoked when asked to', async () => {
    const owner = await storeOwner(`keep.${t}`);
    const active = async () =>
      (
        await migrator.query<{ n: string }>(
          `SELECT count(*) AS n FROM app.staff_credentials c JOIN app.staff_accounts a ON a.user_id = c.user_id
            WHERE a.login_name = $1 AND c.revoked_at IS NULL`,
          [owner.login],
        )
      ).rows[0].n;
    expect(await active()).toBe('1');
    await issueInvite(migrator, owner.login, { keepCredential: true });
    expect(await active()).toBe('1');
    await issueInvite(migrator, owner.login);
    expect(await active()).toBe('0');
  });
});
