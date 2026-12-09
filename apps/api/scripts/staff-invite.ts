import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const SECRET = '/run/secrets/pg_migrator_password';
const LOGIN_NAME = /^[a-z][a-z0-9._-]{2,31}$/;

export type BreakGlassInvite = {
  userId: string;
  token: string;
  expiresAt: Date;
  created: boolean;
};

export async function revokeCredential(
  client: pg.Client,
  userId: string,
): Promise<void> {
  await client.query(
    `UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = $1
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
}

export async function issueInvite(
  client: pg.Client,
  loginName: string,
  options: { keepCredential?: boolean; inTransaction?: boolean } = {},
): Promise<BreakGlassInvite> {
  if (!LOGIN_NAME.test(loginName)) {
    throw new Error('login name must match ^[a-z][a-z0-9._-]{2,31}$');
  }
  const own = options.inTransaction !== true;
  if (own) {
    await client.query('BEGIN');
  }
  try {
    let created = false;
    const found = await client.query<{ user_id: string }>(
      'SELECT user_id FROM app.staff_accounts WHERE login_name = $1',
      [loginName],
    );
    let userId = found.rows[0]?.user_id;
    if (userId === undefined) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      );
      userId = user.rows[0].id;
      await client.query(
        'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
        [userId, loginName],
      );
      created = true;
    }
    await client.query(
      `UPDATE app.staff_invites SET revoked_at = clock_timestamp()
        WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
      [userId],
    );
    if (options.keepCredential !== true) {
      await revokeCredential(client, userId);
    }
    const token = randomBytes(32).toString('base64url');
    const invite = await client.query<{ expires_at: Date }>(
      `INSERT INTO app.staff_invites (user_id, token_hash, created_by, expires_at)
       VALUES ($1, $2, $1, now()) RETURNING expires_at`,
      [userId, createHash('sha256').update(token, 'utf8').digest()],
    );
    await client.query(
      `INSERT INTO app.security_events (event_type, severity, subject_user_id, correlation_id, details)
       VALUES ('staff.break_glass_invite', 'HIGH', $1, gen_random_uuid(), '{"reason":"store_migrator"}')`,
      [userId],
    );
    if (own) {
      await client.query('COMMIT');
    }
    return { userId, token, expiresAt: invite.rows[0].expires_at, created };
  } catch (error) {
    if (own) {
      await client.query('ROLLBACK');
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const loginName = process.argv[2] ?? '';
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    const invite = await issueInvite(client, loginName);
    console.log(
      `staff user: ${invite.userId}${invite.created ? ' (new)' : ''}`,
    );
    console.log(`invite expires: ${invite.expiresAt.toISOString()}`);
    console.log(`invite token (shown once): ${invite.token}`);
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(`FAIL: ${(error as Error).message}`);
    process.exitCode = 1;
  });
}
