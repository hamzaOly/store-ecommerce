import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { SYSTEM, grantActiveLocations } from './break-glass.ts';
import { issueInvite } from './staff-invite.ts';

const SECRET = '/run/secrets/pg_migrator_password';
const ROLE_CODE = 'store_owner';

const ACTIVE_OWNERS = `
  SELECT ur.user_id FROM app.user_roles ur
    JOIN app.roles r ON r.id = ur.role_id
    JOIN app.users u ON u.id = ur.user_id
   WHERE r.family = 'STORE_OWNER' AND ur.revoked_at IS NULL AND u.status = 'ACTIVE'`;

async function begin(client: pg.Client): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [SYSTEM]);
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext('app.store_owner'))`,
  );
}

export type CreatedOwner = { userId: string; token: string; expiresAt: Date };

export async function createOwner(
  client: pg.Client,
  login: string,
): Promise<CreatedOwner> {
  await begin(client);
  const owners = await client.query(ACTIVE_OWNERS);
  if (owners.rows.length > 0) {
    throw new Error(
      'refused: an active store owner already exists; invite staff from the staff screen',
    );
  }
  const invite = await issueInvite(client, login, { inTransaction: true });
  if (!invite.created) {
    throw new Error('refused: that login already exists');
  }
  const found = await client.query<{ id: string; family: string }>(
    'SELECT id, family FROM app.roles WHERE code = $1',
    [ROLE_CODE],
  );
  let roleId = found.rows[0]?.id;
  if (found.rows[0] !== undefined && found.rows[0].family !== 'STORE_OWNER') {
    throw new Error(`refused: role ${ROLE_CODE} is not a store owner role`);
  }
  if (roleId === undefined) {
    const made = await client.query<{ id: string }>(
      `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
      [ROLE_CODE],
    );
    roleId = made.rows[0]?.id ?? '';
  }
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)`,
    [invite.userId, roleId, SYSTEM],
  );
  await client.query(
    `INSERT INTO app.security_events (event_type, severity, subject_user_id, correlation_id, details)
     VALUES ('staff.break_glass_grant', 'HIGH', $1, gen_random_uuid(), '{"reason":"store_migrator","role":"store_owner"}')`,
    [invite.userId],
  );
  return {
    userId: invite.userId,
    token: invite.token,
    expiresAt: invite.expiresAt,
  };
}

export async function grantFirstLocations(
  client: pg.Client,
  login: string,
): Promise<number> {
  await begin(client);
  const owner = await client.query<{ user_id: string }>(
    `SELECT a.user_id FROM app.staff_accounts a
      WHERE a.login_name = $1 AND a.user_id IN (${ACTIVE_OWNERS})`,
    [login],
  );
  const userId = owner.rows[0]?.user_id;
  if (userId === undefined) {
    throw new Error('refused: no active store owner with that login');
  }
  const others = await client.query(`${ACTIVE_OWNERS} AND ur.user_id <> $1`, [
    userId,
  ]);
  if (others.rows.length > 0) {
    throw new Error(
      'refused: another store owner exists; grant locations from the staff screen',
    );
  }
  const held = await client.query(
    `SELECT 1 FROM app.user_location_grants WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  if (held.rows.length > 0) {
    throw new Error('refused: that owner already holds a location grant');
  }
  const count = await grantActiveLocations(client, userId);
  if (count === 0) {
    throw new Error(
      'refused: no active location yet; the owner creates a warehouse first',
    );
  }
  return count;
}

async function main(): Promise<void> {
  const [command, login = ''] = process.argv.slice(2);
  const apply = process.argv.includes('--yes');
  if (
    (command !== 'create-owner' && command !== 'grant-locations') ||
    login === '' ||
    login.startsWith('--')
  ) {
    throw new Error(
      'usage: ops-bootstrap-owner.ts create-owner|grant-locations <login> [--yes]',
    );
  }
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    try {
      if (command === 'create-owner') {
        const owner = await createOwner(client, login);
        if (apply) {
          await client.query('COMMIT');
          console.log(`store owner: ${owner.userId}`);
          console.log(`invite expires: ${owner.expiresAt.toISOString()}`);
          console.log(`invite token (shown once): ${owner.token}`);
        } else {
          await client.query('ROLLBACK');
          console.log(
            'dry run, nothing changed. Add --yes to create the owner.',
          );
        }
      } else {
        const count = await grantFirstLocations(client, login);
        if (apply) {
          await client.query('COMMIT');
          console.log(`${login}: ${String(count)} new location grants`);
        } else {
          await client.query('ROLLBACK');
          console.log(
            `dry run, nothing changed: ${String(count)} grants would be made. Add --yes to apply.`,
          );
        }
      }
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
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
