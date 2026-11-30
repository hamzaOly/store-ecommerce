import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
const FOREIGN_KEY = '23503';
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

async function one(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

type Staff = Record<'admin' | 'owner' | 'finance' | 'sales', string>;

async function staff(client: pg.Client, disabled: boolean): Promise<Staff> {
  const t = randomBytes(4).toString('hex');
  const user = `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`;
  const admin = await one(client, user);
  const s: Staff = { admin, owner: '', finance: '', sales: '' };
  for (const [key, family] of [
    ['owner', 'STORE_OWNER'],
    ['finance', 'FINANCE'],
    ['sales', 'SALES'],
  ] as const) {
    s[key] = await one(client, user);
    const role = await one(
      client,
      `INSERT INTO app.roles (code, family) VALUES ($1, $2) RETURNING id`,
      [`${key.slice(0, 3)}_${t}`, family],
    );
    await client.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [s[key], role, admin],
    );
    if (disabled) {
      await client.query(
        `UPDATE app.users SET status = 'DISABLED', updated_at = now() WHERE id = $1`,
        [s[key]],
      );
    }
  }
  return s;
}

const CASES: [
  string,
  keyof Staff,
  string,
  (id: string) => unknown[],
  string,
][] = [
  [
    'grant_authority_check',
    'owner',
    'SELECT app.grant_authority_check($1)',
    (id) => [id],
    'grant actor lacks an active store owner role',
  ],
  [
    'refund_staff_check',
    'finance',
    `SELECT app.refund_staff_check($1, ARRAY['FINANCE'])`,
    (id) => [id],
    'refund operator lacks a required role',
  ],
  [
    'supplier_staff_check',
    'sales',
    'SELECT app.supplier_staff_check($1)',
    (id) => [id],
    'supplier operator lacks an active sales role',
  ],
  [
    'transfer_claims_before_insert',
    'finance',
    `INSERT INTO app.transfer_claims (order_id, wallet_method_id, customer_reference, recorded_by) VALUES ($1, $2, 'ref', $3)`,
    (id) => [randomUUID(), randomUUID(), id],
    'recorder lacks an active finance role',
  ],
  [
    'underpayment_notices_before_insert',
    'finance',
    `INSERT INTO app.underpayment_notices (order_id, policy_id, notified_by, deadline_at) VALUES ($1, $2, $3, now() + interval '1 day')`,
    (id) => [randomUUID(), randomUUID(), id],
    'notifier lacks an active finance role',
  ],
  [
    'sales_link_events_before_insert',
    'finance',
    'INSERT INTO app.sales_link_events (order_id, opened_by) VALUES ($1, $2)',
    (id) => [randomUUID(), id],
    'opener lacks an active finance role',
  ],
  [
    'supplier_availability_checks_before_insert',
    'sales',
    `INSERT INTO app.supplier_availability_checks (order_id, offer_id, requested_quantity, result, checked_by) VALUES ($1, $2, 1, 'AVAILABLE', $3)`,
    (id) => [randomUUID(), randomUUID(), id],
    'checker lacks an active sales role',
  ],
];

const PASSED: Record<string, string | null> = {
  grant_authority_check: null,
  refund_staff_check: null,
  supplier_staff_check: null,
  transfer_claims_before_insert: FOREIGN_KEY,
  underpayment_notices_before_insert: CHECK,
  sales_link_events_before_insert: CHECK,
  supplier_availability_checks_before_insert: CHECK,
};

describe('authority checks require an active user (db)', () => {
  const migrator = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await migrator.connect();
  });

  afterAll(async () => {
    await migrator.end();
  });

  async function attempt(sql: string, params: unknown[]): Promise<unknown> {
    await migrator.query('SAVEPOINT probe');
    try {
      await migrator.query(sql, params);
      return null;
    } catch (error) {
      return error;
    } finally {
      await migrator.query('ROLLBACK TO SAVEPOINT probe');
    }
  }

  it.each(CASES)(
    '%s accepts an active user and rejects a disabled one',
    async (name, key, sql, params, message) => {
      await migrator.query('BEGIN');
      try {
        const active = await staff(migrator, false);
        const disabled = await staff(migrator, true);
        await migrator.query(`SELECT set_config('app.actor_id', $1, true)`, [
          active[key],
        ]);
        const passed = (await attempt(sql, params(active[key]))) as {
          code?: string;
        } | null;
        expect(passed?.code ?? null).toBe(PASSED[name]);
        await migrator.query(`SELECT set_config('app.actor_id', $1, true)`, [
          disabled[key],
        ]);
        expect(await attempt(sql, params(disabled[key]))).toMatchObject({
          code: INSUFFICIENT_PRIVILEGE,
          message,
        });
      } finally {
        await migrator.query('ROLLBACK');
      }
    },
  );
});
