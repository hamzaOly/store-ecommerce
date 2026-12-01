import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  createStoreOwner,
  removeStoreOwner,
  type StoreOwner,
} from './owner-fixture.js';

function connect(): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
}

describe('session revocation against concurrent sign-ins (db)', () => {
  const first = connect();
  const second = connect();
  let o: StoreOwner;
  let customer: string;

  const openSession = (user: string, audience: 'CUSTOMER' | 'STAFF') =>
    second.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, mfa_at, expires_at)
       VALUES ($1, $2::app.session_audience, $3,
               CASE WHEN $2::text = 'STAFF' THEN 'PASSWORD_AND_TOTP' ELSE 'PHONE_OTP' END::app.auth_strength,
               CASE WHEN $2::text = 'STAFF' THEN now() END, now() + interval '1 hour')`,
      [user, audience, randomBytes(32)],
    );
  const open = async (user: string) =>
    (
      await first.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM app.user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
        [user],
      )
    ).rows[0].n;
  const raceInto = async (
    user: string,
    audience: 'CUSTOMER' | 'STAFF',
    revoke: () => Promise<unknown>,
  ) => {
    await first.query('BEGIN');
    try {
      await first.query('SELECT now()');
      await delay(20);
      await openSession(user, audience);
      await revoke();
      expect(await open(user)).toBe(0);
    } finally {
      await first.query('ROLLBACK');
    }
  };

  beforeAll(async () => {
    await first.connect();
    await second.connect();
    o = await createStoreOwner(first);
    customer = (
      await first.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await first.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      [customer, o.keeper],
    ]);
    await first.query('DELETE FROM app.users WHERE id = $1', [customer]);
    await removeStoreOwner(first, o);
    await first.end();
    await second.end();
  });

  it('disables a user whose session began after the transaction', () =>
    raceInto(customer, 'CUSTOMER', () =>
      first.query(
        `UPDATE app.users SET status = 'DISABLED', updated_at = clock_timestamp() WHERE id = $1`,
        [customer],
      ),
    ));

  it('revokes a role whose holder signed in after the transaction', () =>
    raceInto(o.keeper, 'STAFF', () =>
      first.query(
        'UPDATE app.user_roles SET revoked_by = $1, revoked_at = clock_timestamp() WHERE user_id = $2 AND role_id = $3',
        [o.founder, o.keeper, o.keeperRole],
      ),
    ));
});
