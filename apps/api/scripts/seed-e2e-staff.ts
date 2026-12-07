import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import type pg from 'pg';

const SYSTEM = '00000000-0000-4000-8000-000000000001';

export type E2eStaffFamily = 'STORE_OWNER' | 'FINANCE' | 'SALES';

export async function seedE2eStaff(
  client: pg.Client,
  tokenFile: string,
  family: E2eStaffFamily = 'STORE_OWNER',
): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, false)`, [SYSTEM]);
  const suffix = randomBytes(4).toString('hex');
  const user = await client.query<{ id: string }>(
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
  const id = user.rows[0]?.id ?? '';
  await client.query(
    `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version)
     VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
    [id, randomBytes(40)],
  );
  const role = await client.query<{ id: string }>(
    `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
    [`e2e_${family.toLowerCase()}_${suffix}`, family],
  );
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)`,
    [id, role.rows[0]?.id, SYSTEM],
  );
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at, mfa_at)
     VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() + interval '2 hours', now())`,
    [id, createHash('sha256').update(token).digest()],
  );
  writeFileSync(tokenFile, token, { mode: 0o600 });
}
