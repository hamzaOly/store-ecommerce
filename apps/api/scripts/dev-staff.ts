import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { fromBase32, totpAt } from '../src/staff/totp.ts';
import { issueInvite } from './staff-invite.ts';

const SYSTEM = '00000000-0000-4000-8000-000000000001';
const SECRET = '/run/secrets/pg_migrator_password';

export const DEV_ROLES = [
  { login: 'dev.owner', code: 'dev_owner', family: 'STORE_OWNER' },
  { login: 'dev.finance', code: 'dev_finance', family: 'FINANCE' },
  { login: 'dev.sales', code: 'dev_sales', family: 'SALES' },
] as const;

export function assertDevelopment(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('refused: dev-staff never runs with NODE_ENV=production');
  }
}

async function grant(
  client: pg.Client,
  userId: string,
  code: string,
  family: string,
): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, false)`, [SYSTEM]);
  const found = await client.query<{ id: string }>(
    'SELECT id FROM app.roles WHERE code = $1',
    [code],
  );
  let roleId = found.rows[0]?.id;
  if (roleId === undefined) {
    const made = await client.query<{ id: string }>(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [code, family],
    );
    roleId = made.rows[0]?.id ?? '';
  }
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by)
     SELECT $1, $2, $3
      WHERE NOT EXISTS (
        SELECT 1 FROM app.user_roles WHERE user_id = $1 AND role_id = $2 AND revoked_at IS NULL)`,
    [userId, roleId, SYSTEM],
  );
}

async function post<T>(base: string, path: string, body: unknown): Promise<T> {
  const origin = process.env.DEV_STAFF_ORIGIN ?? 'http://localhost:5174';
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`${path} answered ${res.status}`);
  }
  return (await res.json()) as T;
}

async function main(): Promise<void> {
  assertDevelopment(process.env);
  const base = process.env.DEV_STAFF_API ?? 'http://app:3000';
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    for (const role of DEV_ROLES) {
      const invite = await issueInvite(client, role.login);
      await grant(client, invite.userId, role.code, role.family);
      const started = await post<{ secret: string; uri: string }>(
        base,
        '/staff/invites/start',
        { token: invite.token },
      );
      const password = `Dev-${randomBytes(12).toString('base64url')}`;
      const code = totpAt(
        fromBase32(started.secret),
        Math.floor(Date.now() / 30_000),
      );
      await post(base, '/staff/invites/complete', {
        token: invite.token,
        password,
        code,
      });
      console.log(`${role.family}`);
      console.log(`  login:    ${role.login}`);
      console.log(`  password: ${password}`);
      console.log(`  totp:     ${started.secret}`);
      console.log(`  uri:      ${started.uri}`);
    }
    console.log('Synthetic accounts for local development only.');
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
