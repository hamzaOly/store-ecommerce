import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const RESTRICT = '23001';
const INSUFFICIENT_PRIVILEGE = '42501';

function connect(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

const bytes = (length: number): Buffer => randomBytes(length);

async function inRollback(
  client: pg.Client,
  body: () => Promise<void>,
): Promise<void> {
  await client.query('BEGIN');
  try {
    await body();
  } finally {
    await client.query('ROLLBACK');
  }
}

async function rejects(
  client: pg.Client,
  code: string,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

async function user(client: pg.Client, kind = 'CUSTOMER'): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ($1, 'en', now()) RETURNING id`,
    [kind],
  );
  return rows[0].id;
}

const PHONE = `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, CASE WHEN $4::boolean THEN now() END)`;
const OTP = `INSERT INTO app.otp_challenges (purpose, user_id, phone_blind_index, blind_index_key_version, code_hash, attempt_count, expires_at) VALUES ($1, $2, $3, 1, $4, $5, now() + $6::interval)`;
const SESSION = `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'SOCIAL_AND_PHONE_OTP', now() + $3::interval)`;
const IDENTITY = `INSERT INTO app.external_identities (user_id, provider, issuer, subject) VALUES ($1, $2, $3, $4)`;
const GRANT = `INSERT INTO app.user_roles (user_id, role_id, granted_by, revoked_by, revoked_at) VALUES ($1, $2, $3, $4, $5)`;

describe('identity and RBAC constraints (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('generates UUIDv7 ids', () =>
    inRollback(owner, async () => {
      const id = await user(owner);
      const { rows } = await owner.query<{ version: number }>(
        'SELECT uuid_extract_version($1::uuid) AS version',
        [id],
      );
      expect(rows[0].version).toBe(7);
    }));

  it('bounds contact name length', () =>
    inRollback(owner, async () => {
      const sql = `INSERT INTO app.users (kind, locale, contact_name, updated_at) VALUES ('CUSTOMER', 'en', $1, now())`;
      await rejects(owner, CHECK, sql, ['']);
      await rejects(owner, CHECK, sql, ['x'.repeat(201)]);
      await owner.query(sql, ['x'.repeat(200)]);
    }));

  it('enforces identity issuer, subject and uniqueness', () =>
    inRollback(owner, async () => {
      const id = await user(owner);
      const other = await user(owner);
      await rejects(owner, CHECK, IDENTITY, [
        id,
        'GOOGLE',
        'https://appleid.apple.com',
        's1',
      ]);
      await rejects(owner, CHECK, IDENTITY, [
        id,
        'GOOGLE',
        'https://accounts.google.com',
        '',
      ]);
      await owner.query(IDENTITY, [
        id,
        'GOOGLE',
        'https://accounts.google.com',
        's1',
      ]);
      await rejects(owner, UNIQUE, IDENTITY, [
        other,
        'GOOGLE',
        'https://accounts.google.com',
        's1',
      ]);
      await rejects(owner, FOREIGN_KEY, IDENTITY, [
        '00000000-0000-7000-8000-000000000000',
        'APPLE',
        'https://appleid.apple.com',
        's2',
      ]);
    }));

  it('keeps one verified owner per phone and one verified phone per user', () =>
    inRollback(owner, async () => {
      const a = await user(owner);
      const b = await user(owner);
      const index = bytes(32);
      await rejects(owner, CHECK, PHONE, [a, bytes(40), bytes(31), false]);
      await rejects(owner, CHECK, PHONE, [a, bytes(28), bytes(32), false]);
      await owner.query(PHONE, [a, bytes(40), index, false]);
      await owner.query(PHONE, [b, bytes(40), index, false]);
      await owner.query(PHONE, [a, bytes(40), index, true]);
      await rejects(owner, UNIQUE, PHONE, [b, bytes(40), index, true]);
      await rejects(owner, UNIQUE, PHONE, [a, bytes(40), bytes(32), true]);
      await owner.query(
        'UPDATE app.user_phones SET removed_at = now() WHERE user_id = $1 AND verified_at IS NOT NULL',
        [a],
      );
      await owner.query(PHONE, [b, bytes(40), index, true]);
    }));

  it('validates OTP challenges', () =>
    inRollback(owner, async () => {
      await rejects(owner, CHECK, OTP, [
        'PHONE_VERIFY',
        null,
        bytes(32),
        bytes(32),
        0,
        '5 minutes',
      ]);
      await rejects(owner, CHECK, OTP, [
        'SIGN_IN',
        null,
        bytes(32),
        bytes(32),
        0,
        '0 seconds',
      ]);
      await rejects(owner, CHECK, OTP, [
        'SIGN_IN',
        null,
        bytes(32),
        bytes(32),
        -1,
        '5 minutes',
      ]);
      await rejects(owner, CHECK, OTP, [
        'SIGN_IN',
        null,
        bytes(32),
        bytes(16),
        0,
        '5 minutes',
      ]);
      await owner.query(OTP, [
        'SIGN_IN',
        null,
        bytes(32),
        bytes(32),
        0,
        '5 minutes',
      ]);
      await owner.query(OTP, [
        'PHONE_VERIFY',
        await user(owner),
        bytes(32),
        bytes(32),
        0,
        '5 minutes',
      ]);
    }));

  it('validates sessions and token uniqueness', () =>
    inRollback(owner, async () => {
      const id = await user(owner);
      const token = bytes(32);
      await rejects(owner, CHECK, SESSION, [id, bytes(16), '1 hour']);
      await rejects(owner, CHECK, SESSION, [id, bytes(32), '-1 second']);
      await owner.query(SESSION, [id, token, '1 hour']);
      await rejects(owner, UNIQUE, SESSION, [id, token, '1 hour']);
    }));

  it('validates role and permission codes', () =>
    inRollback(owner, async () => {
      await rejects(
        owner,
        CHECK,
        `INSERT INTO app.roles (code, family) VALUES ('Finance', 'FINANCE')`,
      );
      await rejects(
        owner,
        CHECK,
        `INSERT INTO app.permissions (code) VALUES ('orders')`,
      );
      await owner.query(
        `INSERT INTO app.roles (code, family) VALUES ('finance_reviewer', 'FINANCE')`,
      );
      await owner.query(
        `INSERT INTO app.permissions (code) VALUES ('orders:read')`,
      );
    }));

  it('prevents self-grant, half revocation and duplicate active roles', () =>
    inRollback(owner, async () => {
      const staff = await user(owner, 'STAFF');
      const admin = await user(owner, 'STAFF');
      const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO app.roles (code, family) VALUES ('sales_agent', 'SALES') RETURNING id`,
      );
      const role = rows[0].id;
      await rejects(owner, CHECK, GRANT, [admin, role, admin, null, null]);
      await rejects(owner, CHECK, GRANT, [
        staff,
        role,
        admin,
        null,
        new Date(),
      ]);
      await owner.query(GRANT, [staff, role, admin, null, null]);
      await rejects(owner, UNIQUE, GRANT, [staff, role, admin, null, null]);
      await owner.query(
        'UPDATE app.user_roles SET revoked_by = $1, revoked_at = now() WHERE user_id = $2',
        [admin, staff],
      );
      await owner.query(GRANT, [staff, role, admin, null, null]);
    }));

  it('restricts deleting a user with dependent rows', () =>
    inRollback(owner, async () => {
      const id = await user(owner);
      await owner.query(IDENTITY, [
        id,
        'APPLE',
        'https://appleid.apple.com',
        's3',
      ]);
      await rejects(owner, RESTRICT, 'DELETE FROM app.users WHERE id = $1', [
        id,
      ]);
    }));
});

describe('store_app identity and RBAC privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it('inserts rows and updates granted columns', () =>
    inRollback(app, async () => {
      const id = await user(app);
      await app.query(SESSION, [id, bytes(32), '1 hour']);
      await app.query(
        'UPDATE app.user_sessions SET revoked_at = now() WHERE user_id = $1',
        [id],
      );
      await app.query(
        `UPDATE app.users SET locale = 'ar', updated_at = now() WHERE id = $1`,
        [id],
      );
    }));

  it.each([
    ['UPDATE app.users SET kind = $1', ['STAFF']],
    ['UPDATE app.user_sessions SET token_hash = $1', [bytes(32)]],
    ['UPDATE app.user_phones SET phone_blind_index = $1', [bytes(32)]],
    ['UPDATE app.user_roles SET granted_by = $1', [null]],
    ['DELETE FROM app.users', []],
    ['DELETE FROM app.user_sessions', []],
    ['DELETE FROM app.user_roles', []],
    [`INSERT INTO app.roles (code, family) VALUES ('x_role', 'SALES')`, []],
    [`INSERT INTO app.permissions (code) VALUES ('x:y')`, []],
    ['DELETE FROM app.role_permissions', []],
  ])('denies %s', async (sql: string, params: unknown[]) => {
    await expect(app.query(sql, params)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
