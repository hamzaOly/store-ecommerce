import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { SYSTEM, grantActiveLocations } from './break-glass.ts';
import { assertDevelopment } from './dev-staff.ts';

const SECRET = '/run/secrets/pg_migrator_password';
const OWNER = 'dev.owner';

export async function grantOwnerLocations(
  client: pg.Client,
  login: string = OWNER,
): Promise<number> {
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.actor_id', $1, true)`, [SYSTEM]);
    const owner = await client.query<{ user_id: string }>(
      `SELECT a.user_id FROM app.staff_accounts a
        WHERE a.login_name = $1
          AND EXISTS (
            SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
             WHERE ur.user_id = a.user_id AND ur.revoked_at IS NULL AND r.family = 'STORE_OWNER')`,
      [login],
    );
    const userId = owner.rows[0]?.user_id;
    if (userId === undefined) {
      throw new Error('no active store owner with that login');
    }
    const count = await grantActiveLocations(client, userId);
    await client.query('COMMIT');
    return count;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main(): Promise<void> {
  assertDevelopment(process.env);
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    const count = await grantOwnerLocations(client);
    console.log(`${OWNER}: ${String(count)} new location grants`);
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'failed');
    process.exitCode = 1;
  });
}
