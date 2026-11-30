import { randomBytes } from 'node:crypto';
import pg from 'pg';

export type StoreOwner = {
  founder: string;
  owner: string;
  keeper: string;
  role: string;
  keeperRole: string;
};

async function id(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

export async function createStoreOwner(
  migrator: pg.Client,
): Promise<StoreOwner> {
  const staff = `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`;
  const founder = await id(migrator, staff);
  const owner = await id(migrator, staff);
  const keeper = await id(migrator, staff);
  const t = randomBytes(4).toString('hex');
  const role = await id(
    migrator,
    `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
    [`own_${t}`],
  );
  const keeperRole = await id(
    migrator,
    `INSERT INTO app.roles (code, family) VALUES ($1, 'WAREHOUSE_OPERATIONS') RETURNING id`,
    [`whs_${t}`],
  );
  const grant =
    'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)';
  await migrator.query(grant, [owner, role, founder]);
  await migrator.query(grant, [keeper, keeperRole, founder]);
  return { founder, owner, keeper, role, keeperRole };
}

export async function removeStoreOwner(
  migrator: pg.Client,
  o: StoreOwner,
): Promise<void> {
  const roles = [o.role, o.keeperRole];
  await migrator.query(
    'DELETE FROM app.user_location_grants WHERE user_id = $1',
    [o.keeper],
  );
  await migrator.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
    roles,
  ]);
  await migrator.query('DELETE FROM app.roles WHERE id = ANY($1)', [roles]);
  await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [
    [o.owner, o.keeper, o.founder],
  ]);
}

export async function actAsKeeper(
  client: pg.Client,
  o: StoreOwner,
  location: string,
): Promise<void> {
  const actor = `SELECT set_config('app.actor_id', $1, true)`;
  await client.query(actor, [o.owner]);
  await client.query(
    'INSERT INTO app.user_location_grants (user_id, location_id, granted_by) VALUES ($1, $2, $3)',
    [o.keeper, location, o.owner],
  );
  await client.query(actor, [o.keeper]);
}
