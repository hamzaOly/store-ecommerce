import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import {
  createStoreOwner,
  removeStoreOwner,
  type StoreOwner,
} from './owner-fixture.js';

const DENIED = '42501';
const CHECK = '23514';
const HASH = '$argon2id$v=19$m=65536,t=3,p=4$fixture';

function connect(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

const bytes = (n: number) => randomBytes(n);

describe('staff credential rules in the database (db)', () => {
  const migrator = connect('store_migrator', 'pg_migrator_password');
  const app = connect('store_app', 'pg_app_password');
  let o: StoreOwner;
  let target: string;
  let other: string;

  const as = async (actor: string | null, body: () => Promise<void>) => {
    await app.query('BEGIN');
    try {
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        actor ?? '',
      ]);
      await body();
    } finally {
      await app.query('ROLLBACK');
    }
  };
  const refused = async (run: () => Promise<unknown>, code: string) => {
    await app.query('SAVEPOINT expected');
    await expect(run()).rejects.toMatchObject({ code });
    await app.query('ROLLBACK TO SAVEPOINT expected');
  };
  const fails = (sql: string, params: unknown[], code: string) =>
    refused(() => app.query(sql, params), code);
  const newStaff = async (login: string) => {
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await migrator.query(
      'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
      [rows[0].id, login],
    );
    return rows[0].id;
  };
  const invite = async (user: string, by: string) =>
    (
      await app.query<{ id: string; created_at: Date; expires_at: Date }>(
        `INSERT INTO app.staff_invites (user_id, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, now() + interval '30 days') RETURNING id, created_at, expires_at`,
        [user, bytes(32), by],
      )
    ).rows[0];
  const consume = async (inviteId: string) => {
    await app.query(
      'UPDATE app.staff_invites SET totp_ciphertext = $2, totp_key_version = 1 WHERE id = $1',
      [inviteId, bytes(40)],
    );
    await app.query(
      'UPDATE app.staff_invites SET used_at = clock_timestamp() WHERE id = $1',
      [inviteId],
    );
  };
  const credential = async (user: string) =>
    (
      await app.query<{ id: string }>(
        `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version, totp_last_step)
         VALUES ($1, $2, $3, 1, 100) RETURNING id`,
        [user, HASH, bytes(40)],
      )
    ).rows[0].id;
  const enrolled = async (user: string) => {
    const i = await invite(user, o.owner);
    await consume(i.id);
    return credential(user);
  };

  beforeAll(async () => {
    await migrator.connect();
    await app.connect();
    o = await createStoreOwner(migrator);
    const t = randomBytes(3).toString('hex');
    target = await newStaff(`target.${t}`);
    other = await newStaff(`other.${t}`);
    for (const staff of [o.owner, o.keeper]) {
      await migrator.query(
        'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
        [staff, `fx${staff.slice(-8)}.${t}`],
      );
    }
  });

  afterAll(async () => {
    const ids = [target, other, o.owner, o.keeper];
    await migrator.query(
      'DELETE FROM app.staff_recovery_codes WHERE credential_id IN (SELECT id FROM app.staff_credentials WHERE user_id = ANY($1))',
      [ids],
    );
    await migrator.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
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
    await migrator.query(
      'DELETE FROM app.staff_accounts WHERE user_id = ANY($1)',
      [ids],
    );
    await removeStoreOwner(migrator, o);
    await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [
      [target, other],
    ]);
    await app.end();
    await migrator.end();
  });

  it('lets only an active Store Owner create staff accounts, never for themselves', async () => {
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const fresh = rows[0].id;
    try {
      const sql =
        'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $3)';
      await as(o.keeper, () =>
        fails(sql, [fresh, 'fresh.one', o.keeper], DENIED),
      );
      await as(o.owner, () =>
        fails(sql, [o.owner, 'self.one', o.owner], CHECK),
      );
      await as(o.owner, async () => {
        await fails(sql, [fresh, 'fresh.one', o.keeper], '23514');
      });
      await as(o.owner, async () => {
        const created = await app.query<{ created_at: Date }>(
          `${sql} RETURNING created_at`,
          [fresh, 'fresh.one', o.owner],
        );
        expect(created.rows).toHaveLength(1);
      });
      await as(o.owner, () => fails(sql, [fresh, 'Bad Name', o.owner], CHECK));
      await as(null, () => fails(sql, [fresh, 'fresh.one', o.owner], CHECK));
    } finally {
      await migrator.query('DELETE FROM app.users WHERE id = $1', [fresh]);
    }
  });

  it('refuses a staff account for a customer user', () =>
    as(o.owner, async () => {
      const { rows } = await app.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
      );
      await fails(
        'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $3)',
        [rows[0].id, 'customer.one', o.owner],
        CHECK,
      );
    }));

  it('sets invite times in the database and allows one open invite per user', () =>
    as(o.owner, async () => {
      const i = await invite(target, o.owner);
      expect(i.expires_at.getTime() - i.created_at.getTime()).toBe(
        24 * 3600 * 1000,
      );
      await refused(() => invite(target, o.owner), '23505');
    }));

  it('lets only an active Store Owner invite, never for themselves', async () => {
    await as(o.keeper, () => refused(() => invite(target, o.keeper), DENIED));
    await as(o.owner, () => refused(() => invite(target, o.keeper), CHECK));
    await as(o.owner, () => refused(() => invite(o.owner, o.owner), DENIED));
    await as(null, () => refused(() => invite(target, o.owner), CHECK));
  });

  it('uses an invite only once, only after TOTP setup and only before expiry', async () => {
    await as(o.owner, async () => {
      const i = await invite(target, o.owner);
      await fails(
        'UPDATE app.staff_invites SET used_at = clock_timestamp() WHERE id = $1',
        [i.id],
        CHECK,
      );
      await consume(i.id);
      await fails(
        'UPDATE app.staff_invites SET used_at = NULL WHERE id = $1',
        [i.id],
        CHECK,
      );
      await fails(
        'UPDATE app.staff_invites SET revoked_at = clock_timestamp() WHERE id = $1',
        [i.id],
        CHECK,
      );
    });
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.staff_invites (user_id, token_hash, created_by, expires_at) VALUES ($1, $2, $1, now()) RETURNING id`,
      [other, bytes(32)],
    );
    try {
      await migrator.query(
        `ALTER TABLE app.staff_invites DISABLE TRIGGER staff_invites_guard`,
      );
      await migrator.query(
        `UPDATE app.staff_invites SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour' WHERE id = $1`,
        [rows[0].id],
      );
      await migrator.query(
        `ALTER TABLE app.staff_invites ENABLE TRIGGER staff_invites_guard`,
      );
      await as(null, () =>
        fails(
          'UPDATE app.staff_invites SET totp_ciphertext = $2, totp_key_version = 1 WHERE id = $1',
          [rows[0].id, bytes(40)],
          CHECK,
        ),
      );
    } finally {
      await migrator.query(
        `ALTER TABLE app.staff_invites ENABLE TRIGGER staff_invites_guard`,
      );
      await migrator.query('DELETE FROM app.staff_invites WHERE id = $1', [
        rows[0].id,
      ]);
    }
  });

  it('lets only a Store Owner who is not the invitee revoke an invite', async () => {
    await as(o.owner, async () => {
      const i = await invite(target, o.owner);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        o.keeper,
      ]);
      await fails(
        'UPDATE app.staff_invites SET revoked_at = clock_timestamp() WHERE id = $1',
        [i.id],
        DENIED,
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [target]);
      await fails(
        'UPDATE app.staff_invites SET revoked_at = clock_timestamp() WHERE id = $1',
        [i.id],
        DENIED,
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [o.owner]);
      await app.query(
        'UPDATE app.staff_invites SET revoked_at = clock_timestamp() WHERE id = $1',
        [i.id],
      );
    });
  });

  it('creates a credential only with an invite consumed in the same transaction', async () => {
    await as(null, () => refused(() => credential(target), DENIED));
    await as(o.owner, async () => {
      const i = await invite(target, o.owner);
      await refused(() => credential(target), DENIED);
      await consume(i.id);
      await credential(target);
      await refused(() => credential(target), '23505');
    });
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.staff_invites (user_id, token_hash, created_by, expires_at) VALUES ($1, $2, $1, now()) RETURNING id`,
      [other, bytes(32)],
    );
    try {
      await migrator.query(
        'UPDATE app.staff_invites SET totp_ciphertext = $2, totp_key_version = 1 WHERE id = $1',
        [rows[0].id, bytes(40)],
      );
      await migrator.query(
        'UPDATE app.staff_invites SET used_at = clock_timestamp() WHERE id = $1',
        [rows[0].id],
      );
      await as(null, () => refused(() => credential(other), DENIED));
    } finally {
      await migrator.query('DELETE FROM app.staff_invites WHERE id = $1', [
        rows[0].id,
      ]);
    }
  });

  it('creates at most 10 recovery codes, only with their credential, and keeps used codes used', async () => {
    await as(o.owner, async () => {
      const id = await enrolled(target);
      for (let i = 0; i < 10; i += 1) {
        await app.query(
          'INSERT INTO app.staff_recovery_codes (credential_id, code_hash) VALUES ($1, $2)',
          [id, bytes(32)],
        );
      }
      await fails(
        'INSERT INTO app.staff_recovery_codes (credential_id, code_hash) VALUES ($1, $2)',
        [id, bytes(32)],
        CHECK,
      );
      const code = await app.query<{ id: string }>(
        'SELECT id FROM app.staff_recovery_codes WHERE credential_id = $1 LIMIT 1',
        [id],
      );
      await app.query(
        'UPDATE app.staff_recovery_codes SET used_at = clock_timestamp() WHERE id = $1',
        [code.rows[0].id],
      );
      await fails(
        'UPDATE app.staff_recovery_codes SET used_at = NULL WHERE id = $1',
        [code.rows[0].id],
        CHECK,
      );
    });
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, $2, $3, 1) RETURNING id`,
      [other, HASH, bytes(40)],
    );
    try {
      await as(null, () =>
        fails(
          'INSERT INTO app.staff_recovery_codes (credential_id, code_hash) VALUES ($1, $2)',
          [rows[0].id, bytes(32)],
          DENIED,
        ),
      );
    } finally {
      await migrator.query('DELETE FROM app.staff_credentials WHERE id = $1', [
        rows[0].id,
      ]);
    }
  });

  it('only moves the TOTP step forward and keeps revocation final', () =>
    as(o.owner, async () => {
      const id = await enrolled(target);
      await fails(
        'UPDATE app.staff_credentials SET totp_last_step = 99 WHERE id = $1',
        [id],
        CHECK,
      );
      await app.query(
        'UPDATE app.staff_credentials SET totp_last_step = 101 WHERE id = $1',
        [id],
      );
      await app.query(
        'UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1',
        [id, o.owner],
      );
      await fails(
        'UPDATE app.staff_credentials SET revoked_at = NULL, revoked_by = NULL WHERE id = $1',
        [id],
        CHECK,
      );
      await fails(
        'UPDATE app.staff_credentials SET totp_last_step = 200 WHERE id = $1',
        [id],
        CHECK,
      );
    }));

  it('lets only another Store Owner revoke a credential', async () => {
    await as(o.owner, async () => {
      const id = await enrolled(target);
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        o.keeper,
      ]);
      await fails(
        'UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1',
        [id, o.keeper],
        DENIED,
      );
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [o.owner]);
      await fails(
        'UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1',
        [id, o.keeper],
        CHECK,
      );
    });
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, $2, $3, 1) RETURNING id`,
      [o.owner, HASH, bytes(40)],
    );
    try {
      await as(o.owner, () =>
        fails(
          'UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1',
          [rows[0].id, o.owner],
          DENIED,
        ),
      );
    } finally {
      await migrator.query('DELETE FROM app.staff_credentials WHERE id = $1', [
        rows[0].id,
      ]);
    }
  });

  it('revokes staff sessions, not customer sessions, when a credential is revoked', () =>
    as(o.owner, async () => {
      const id = await enrolled(target);
      await app.query(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at) VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now(), now() + interval '1 hour')`,
        [target, bytes(32)],
      );
      await app.query(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
        [target, bytes(32)],
      );
      await app.query(
        'UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1',
        [id, o.owner],
      );
      const open = await app.query<{ audience: string }>(
        'SELECT audience FROM app.user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
        [target],
      );
      expect(open.rows.map((r) => r.audience)).toEqual(['CUSTOMER']);
    }));

  it('requires an active credential and the staff strength for staff sessions', async () => {
    const staffSession = `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at) VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now(), now() + interval '1 hour')`;
    await as(null, () => fails(staffSession, [other, bytes(32)], DENIED));
    await as(o.owner, async () => {
      await enrolled(target);
      await app.query(staffSession, [target, bytes(32)]);
      await fails(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at) VALUES ($1, 'STAFF', $2, 'PHONE_OTP', now(), now() + interval '1 hour')`,
        [target, bytes(32)],
        CHECK,
      );
      await fails(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() + interval '1 hour')`,
        [target, bytes(32)],
        CHECK,
      );
      await fails(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PASSWORD_AND_TOTP', now() + interval '1 hour')`,
        [target, bytes(32)],
        CHECK,
      );
    });
  });

  it('never moves the session MFA time back and freezes it after revocation', () =>
    as(o.owner, async () => {
      await enrolled(target);
      const { rows } = await app.query<{ id: string }>(
        `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at) VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now(), now() + interval '1 hour') RETURNING id`,
        [target, bytes(32)],
      );
      const id = rows[0].id;
      await app.query(
        'UPDATE app.user_sessions SET mfa_at = clock_timestamp() WHERE id = $1',
        [id],
      );
      await fails(
        `UPDATE app.user_sessions SET mfa_at = now() - interval '1 second' WHERE id = $1`,
        [id],
        CHECK,
      );
      await app.query(
        'UPDATE app.user_sessions SET revoked_at = clock_timestamp() WHERE id = $1',
        [id],
      );
      await fails(
        'UPDATE app.user_sessions SET mfa_at = clock_timestamp() WHERE id = $1',
        [id],
        CHECK,
      );
    }));
});
