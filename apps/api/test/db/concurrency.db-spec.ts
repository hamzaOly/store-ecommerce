import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const UNIQUE = '23505';
const USER = `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`;
const PHONE = `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now()) RETURNING id`;

function connect(): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
}

async function insertUser(client: pg.Client): Promise<string> {
  const { rows } = await client.query<{ id: string }>(USER);
  return rows[0].id;
}

function state(query: Promise<unknown>): Promise<'waiting' | 'settled'> {
  return Promise.race([
    query.then(
      () => 'settled' as const,
      () => 'settled' as const,
    ),
    delay(300).then(() => 'waiting' as const),
  ]);
}

describe('verified phone uniqueness under concurrency (db)', () => {
  const a = connect();
  const b = connect();
  const cleanup = connect();

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('makes the second verifier wait, then succeed after the first rolls back', async () => {
    const index = randomBytes(32);
    await a.query('BEGIN');
    await b.query('BEGIN');
    try {
      await a.query(PHONE, [await insertUser(a), randomBytes(40), index]);
      const second = b.query(PHONE, [
        await insertUser(b),
        randomBytes(40),
        index,
      ]);
      expect(await state(second)).toBe('waiting');
      await a.query('ROLLBACK');
      await expect(second).resolves.toMatchObject({ rowCount: 1 });
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
    }
  });

  it('rejects the second verifier after the first commits', async () => {
    const index = randomBytes(32);
    let user = '';
    let phone = '';
    await a.query('BEGIN');
    await b.query('BEGIN');
    try {
      user = await insertUser(a);
      const { rows } = await a.query<{ id: string }>(PHONE, [
        user,
        randomBytes(40),
        index,
      ]);
      phone = rows[0].id;
      const second = b.query(PHONE, [
        await insertUser(b),
        randomBytes(40),
        index,
      ]);
      expect(await state(second)).toBe('waiting');
      await a.query('COMMIT');
      await expect(second).rejects.toMatchObject({ code: UNIQUE });
    } finally {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      if (phone !== '') {
        await cleanup.query('DELETE FROM app.user_phones WHERE id = $1', [
          phone,
        ]);
      }
      if (user !== '') {
        await cleanup.query('DELETE FROM app.users WHERE id = $1', [user]);
      }
    }
  });
});
