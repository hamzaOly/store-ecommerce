import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { assertDevelopment } from './dev-staff.ts';

const SYSTEM = '00000000-0000-4000-8000-000000000001';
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
    const made = await client.query<{ id: string }>(
      `INSERT INTO app.user_location_grants (user_id, location_id, granted_by)
       SELECT $1, l.id, $2 FROM app.inventory_locations l
        WHERE l.status = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1 FROM app.user_location_grants g
             WHERE g.user_id = $1 AND g.location_id = l.id AND g.revoked_at IS NULL)
       RETURNING id`,
      [userId, SYSTEM],
    );
    for (const row of made.rows) {
      await client.query(
        `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
         VALUES ('USER', $1, 'location_grant', $2, 'grant', 'SUCCEEDED', gen_random_uuid(), '{"via":"break_glass"}')`,
        [SYSTEM, row.id],
      );
    }
    if (made.rows.length > 0) {
      await client.query(
        `INSERT INTO app.security_events (event_type, severity, subject_user_id, correlation_id, details)
         VALUES ('staff.break_glass_grant', 'HIGH', $1, gen_random_uuid(), '{"reason":"store_migrator"}')`,
        [userId],
      );
    }
    await client.query('COMMIT');
    return made.rows.length;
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
