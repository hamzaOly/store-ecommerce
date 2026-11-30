import { randomBytes } from 'node:crypto';
import pg from 'pg';

export type StoreOwner = {
  founder: string;
  owner: string;
  role: string;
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
  const role = await id(
    migrator,
    `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
    [`own_${randomBytes(4).toString('hex')}`],
  );
  await migrator.query(
    'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
    [owner, role, founder],
  );
  return { founder, owner, role };
}

export async function removeStoreOwner(
  migrator: pg.Client,
  o: StoreOwner,
): Promise<void> {
  await migrator.query('DELETE FROM app.user_roles WHERE role_id = $1', [
    o.role,
  ]);
  await migrator.query('DELETE FROM app.roles WHERE id = $1', [o.role]);
  await migrator.query('DELETE FROM app.users WHERE id = ANY($1)', [
    [o.owner, o.founder],
  ]);
}
