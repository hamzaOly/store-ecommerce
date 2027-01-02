import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';

function connect(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

const version = (): number => randomInt(1, 2_000_000_000);

const INSERTS: [string, string, () => unknown[]][] = [
  [
    'contact channel policies',
    `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by) VALUES ($1, '+962790000001', '+962790000002', now(), $2)`,
    () => [version()],
  ],
  [
    'wallet methods',
    `INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by) VALUES ($1, 1, 'ar', 'en', true, $2, 1, now(), $3)`,
    () => [`w-${randomBytes(4).toString('hex')}`, randomBytes(60)],
  ],
  [
    'refund policies',
    `INSERT INTO app.refund_policies (version, owner_approval_threshold_fils, active_from, created_by) VALUES ($1, 50000, now(), $2)`,
    () => [version()],
  ],
  [
    'payment policies',
    `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by) VALUES ($1, 1440, now(), $2)`,
    () => [version()],
  ],
  [
    'order policies',
    `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, 3, now(), $2)`,
    () => [version()],
  ],
];

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

async function inRollback(
  client: pg.Client,
  body: () => Promise<void>,
): Promise<void> {
  await client.query('BEGIN');
  try {
    await body();
  } finally {
    await client.query('ROLLBACK');
  }
}

async function rejects(
  client: pg.Client,
  code: string,
  sql: string,
  params: unknown[],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

async function as(client: pg.Client, actor: string | null): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [
    actor ?? '',
  ]);
}

type Office = {
  founder: string;
  owner: string;
  finance: string;
  roles: string[];
};

describe('configuration authority (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  const app = connect('store_app', 'pg_app_password');
  let o: Office;

  beforeAll(async () => {
    await owner.connect();
    await app.connect();
    const t = randomBytes(4).toString('hex');
    const staff = `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`;
    const founder = await one(owner, staff);
    const boss = await one(owner, staff);
    const finance = await one(owner, staff);
    const ownerRole = await one(
      owner,
      `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
      [`own_${t}`],
    );
    const financeRole = await one(
      owner,
      `INSERT INTO app.roles (code, family) VALUES ($1, 'FINANCE') RETURNING id`,
      [`fin_${t}`],
    );
    const grant = `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)`;
    await owner.query(grant, [boss, ownerRole, founder]);
    await owner.query(grant, [finance, financeRole, founder]);
    o = { founder, owner: boss, finance, roles: [ownerRole, financeRole] };
  });

  afterAll(async () => {
    await owner.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
      o.roles,
    ]);
    await owner.query('DELETE FROM app.roles WHERE id = ANY($1)', [o.roles]);
    await owner.query('DELETE FROM app.users WHERE id = ANY($1)', [
      [o.founder, o.owner, o.finance],
    ]);
    await app.end();
    await owner.end();
  });

  it.each(INSERTS)(
    'lets an active store owner insert %s',
    (_name, sql, params) =>
      inRollback(app, async () => {
        await as(app, o.owner);
        await app.query(sql, [...params(), o.owner]);
      }),
  );

  it.each(INSERTS)(
    'rejects %s from a non-owner, another creator or no actor',
    (_name, sql, params) =>
      inRollback(app, async () => {
        await as(app, o.finance);
        await rejects(app, INSUFFICIENT_PRIVILEGE, sql, [
          ...params(),
          o.finance,
        ]);
        await rejects(app, CHECK, sql, [...params(), o.owner]);
        await as(app, null);
        await rejects(app, CHECK, sql, [...params(), o.owner]);
      }),
  );

  it.each(INSERTS)(
    'lets the migrator bootstrap %s without an actor',
    (_name, sql, params) =>
      inRollback(owner, async () => {
        await as(owner, null);
        await owner.query(sql, [...params(), o.founder]);
      }),
  );
});
