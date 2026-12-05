import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';

const AUDIT_ROW = `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id) VALUES ('SERVICE', NULL, 'order', $1::uuid, 'probe', 'SUCCEEDED', $1::uuid)`;
const EVENT_ROW = `INSERT INTO app.security_events (event_type, severity, correlation_id) VALUES ('probe', 'INFO', $1::uuid)`;

function client(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

async function inRollback(
  db: pg.Client,
  work: () => Promise<void>,
): Promise<void> {
  await db.query('BEGIN');
  try {
    await work();
  } finally {
    await db.query('ROLLBACK');
  }
}

async function staffUser(db: pg.Client): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
  return rows[0].id;
}

describe('audit tables reject delete and truncate (db)', () => {
  const migrator = client('store_migrator', 'pg_migrator_password');
  const app = client('store_app', 'pg_app_password');

  beforeAll(async () => {
    await migrator.connect();
    await app.connect();
    await migrator.query(`SET app.audit_cleanup = 'off'`);
  });

  afterAll(async () => {
    await migrator.end();
    await app.end();
  });

  it.each([
    ['audit_logs', AUDIT_ROW],
    ['security_events', EVENT_ROW],
  ])('refuses a delete of a %s row for the migration owner', (table, insert) =>
    inRollback(migrator, async () => {
      await migrator.query(insert, [randomUUID()]);
      await expect(
        migrator.query(`DELETE FROM app.${table}`),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }),
  );

  it.each(['audit_logs', 'security_events'])(
    'refuses a truncate of %s for the migration owner',
    (table) =>
      inRollback(migrator, async () => {
        await expect(
          migrator.query(`TRUNCATE app.${table}`),
        ).rejects.toMatchObject({ code: CHECK_VIOLATION });
      }),
  );

  it('allows a delete and a truncate only with the cleanup flag', () =>
    inRollback(migrator, async () => {
      await migrator.query(`SET LOCAL app.audit_cleanup = 'on'`);
      await migrator.query(AUDIT_ROW, [randomUUID()]);
      const del = await migrator.query(
        `DELETE FROM app.audit_logs WHERE action = 'probe'`,
      );
      expect(del.rowCount).toBe(1);
      await migrator.query('TRUNCATE app.audit_logs');
      await migrator.query('TRUNCATE app.security_events');
    }));

  it('keeps the rows after a rolled back cleanup', async () => {
    const before = await migrator.query<{ n: string }>(
      'SELECT count(*) AS n FROM app.audit_logs',
    );
    await inRollback(migrator, async () => {
      await migrator.query(`SET LOCAL app.audit_cleanup = 'on'`);
      await migrator.query('TRUNCATE app.audit_logs');
    });
    const after = await migrator.query<{ n: string }>(
      'SELECT count(*) AS n FROM app.audit_logs',
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it.each([
    ['DELETE FROM app.audit_logs'],
    ['DELETE FROM app.security_events'],
    ['TRUNCATE app.audit_logs'],
    ['TRUNCATE app.security_events'],
  ])('denies %s to the app role even with the flag', async (sql) => {
    await app.query(`SET app.audit_cleanup = 'on'`);
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    await app.query(`RESET app.audit_cleanup`);
  });
});

describe('role grants are audited by the database (db)', () => {
  const migrator = client('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await migrator.connect();
  });

  afterAll(async () => {
    await migrator.end();
  });

  async function role(): Promise<string> {
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO app.roles (code, family) VALUES ($1, 'WAREHOUSE_OPERATIONS') RETURNING id`,
      [`aud_${randomBytes(4).toString('hex')}`],
    );
    return rows[0].id;
  }

  type Row = {
    actor_kind: string;
    actor_id: string | null;
    entity_type: string;
    entity_id: string;
    action: string;
    details: { user: string; role: string };
  };

  async function rowsFor(id: string): Promise<Row[]> {
    const { rows } = await migrator.query<Row>(
      `SELECT actor_kind, actor_id, entity_type, entity_id, action, details FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at, action`,
      [id],
    );
    return rows;
  }

  it('records a grant and a revoke as a service row without an actor', () =>
    inRollback(migrator, async () => {
      const founder = await staffUser(migrator);
      const member = await staffUser(migrator);
      const roleId = await role();
      const { rows } = await migrator.query<{ id: string }>(
        `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3) RETURNING id`,
        [member, roleId, founder],
      );
      const grant = rows[0].id;
      expect(await rowsFor(grant)).toEqual([
        {
          actor_kind: 'SERVICE',
          actor_id: null,
          entity_type: 'user_role',
          entity_id: grant,
          action: 'role.grant',
          details: { user: member, role: roleId },
        },
      ]);
      await migrator.query(
        `UPDATE app.user_roles SET revoked_by = $2, revoked_at = now() WHERE id = $1`,
        [grant, founder],
      );
      const after = await rowsFor(grant);
      expect(after.map((r) => r.action)).toEqual(['role.grant', 'role.revoke']);
    }));

  it('records the acting user when the session names one', () =>
    inRollback(migrator, async () => {
      const founder = await staffUser(migrator);
      const member = await staffUser(migrator);
      const roleId = await role();
      await migrator.query(`SELECT set_config('app.actor_id', $1, true)`, [
        founder,
      ]);
      const { rows } = await migrator.query<{ id: string }>(
        `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3) RETURNING id`,
        [member, roleId, founder],
      );
      const [row] = await rowsFor(rows[0].id);
      expect(row.actor_kind).toBe('USER');
      expect(row.actor_id).toBe(founder);
      expect(row.action).toBe('role.grant');
    }));

  it('writes no row for an update that revokes nothing', () =>
    inRollback(migrator, async () => {
      const founder = await staffUser(migrator);
      const member = await staffUser(migrator);
      const roleId = await role();
      const { rows } = await migrator.query<{ id: string }>(
        `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3) RETURNING id`,
        [member, roleId, founder],
      );
      await migrator.query(
        `UPDATE app.user_roles SET revoked_by = NULL, revoked_at = NULL WHERE id = $1`,
        [rows[0].id],
      );
      expect((await rowsFor(rows[0].id)).map((r) => r.action)).toEqual([
        'role.grant',
      ]);
    }));
});
