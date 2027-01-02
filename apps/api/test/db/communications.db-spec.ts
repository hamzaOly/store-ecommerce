import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const CHECK = '23514';
const UNIQUE = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const WALLET = `INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by) VALUES ($1, $2, $3, 'Wallet', true, $4, $5, now(), $6)`;
const CHANNELS = `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by) VALUES ($1, $2, $3, now(), $4)`;
const CONFIRM = `INSERT INTO app.message_receipt_confirmations (order_id, sender_phone_matched, confirmed_by) VALUES ($1, $2, $3) RETURNING id`;

function connect(user: string, secret: string): pg.Client {
  return new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user,
    password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
  });
}

const tag = (): string => randomBytes(4).toString('hex');

function reference(): string {
  const part = (): string =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      '',
    );
  return `ST-${part()}-${part()}`;
}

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
  params: unknown[] = [],
): Promise<void> {
  await client.query('SAVEPOINT probe');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('ROLLBACK TO SAVEPOINT probe');
}

async function actor(
  client: pg.Client,
  user: string,
  local = true,
): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, $2)`, [
    user,
    local,
  ]);
}

async function staff(client: pg.Client): Promise<string> {
  return one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
}

type Desk = {
  admin: string;
  finance: string;
  sales: string;
  customer: string;
  order: string;
  roles: string[];
  policy: string;
};

async function grantRole(
  client: pg.Client,
  user: string,
  family: string,
  admin: string,
): Promise<string> {
  const role = await one(
    client,
    `INSERT INTO app.roles (code, family) VALUES ($1, $2) RETURNING id`,
    [`r_${tag()}`, family],
  );
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)`,
    [user, role, admin],
  );
  return role;
}

async function desk(client: pg.Client, local = true): Promise<Desk> {
  const admin = await staff(client);
  await actor(client, admin, local);
  const finance = await staff(client);
  const sales = await staff(client);
  const roles = [
    await grantRole(client, finance, 'FINANCE', admin),
    await grantRole(client, sales, 'SALES', admin),
  ];
  const customer = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
  );
  const phone = await one(
    client,
    `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now()) RETURNING id`,
    [customer, randomBytes(40), randomBytes(32)],
  );
  const policy = await one(
    client,
    `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by) VALUES ($1, 60, 30, 2, 5, now() - interval '1 minute', $2) RETURNING id`,
    [randomInt(1, 2_000_000_000), admin],
  );
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), customer, phone, randomBytes(32), `k-${tag()}`, policy],
  );
  return { admin, finance, sales, customer, order, roles, policy };
}

async function communication(
  client: pg.Client,
  order: string,
): Promise<string> {
  const { rows } = await client.query<{ communication_status: string }>(
    'SELECT communication_status FROM app.orders WHERE id = $1',
    [order],
  );
  return rows[0].communication_status;
}

async function removeDesk(client: pg.Client, d: Desk): Promise<void> {
  await client.query(
    'DELETE FROM app.message_receipt_confirmations WHERE order_id = $1',
    [d.order],
  );
  await client.query(
    'DELETE FROM app.order_status_events WHERE order_id = $1',
    [d.order],
  );
  await client.query('DELETE FROM app.outbox_events WHERE aggregate_id = $1', [
    d.order,
  ]);
  await client.query('DELETE FROM app.orders WHERE id = $1', [d.order]);
  await client.query('DELETE FROM app.order_policies WHERE id = $1', [
    d.policy,
  ]);
  await client.query('DELETE FROM app.user_phones WHERE user_id = $1', [
    d.customer,
  ]);
  await client.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
    d.roles,
  ]);
  await client.query('DELETE FROM app.roles WHERE id = ANY($1)', [d.roles]);
  await client.query('DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [
    [d.admin, d.finance, d.sales, d.customer],
  ]);
  await client.query('DELETE FROM app.users WHERE id = ANY($1)', [
    [d.admin, d.finance, d.sales, d.customer],
  ]);
}

describe('wallet and contact channel constraints (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('versions wallet methods and rejects a duplicate version', () =>
    inRollback(owner, async () => {
      const admin = await staff(owner);
      const code = `w-${tag()}`;
      await owner.query(WALLET, [code, 1, 'ar', randomBytes(60), 1, admin]);
      await owner.query(WALLET, [code, 2, 'ar', randomBytes(60), 1, admin]);
      await rejects(owner, UNIQUE, WALLET, [
        code,
        2,
        'ar',
        randomBytes(60),
        1,
        admin,
      ]);
    }));

  it.each([
    ['short payee ciphertext', 1, 'ar', 28, 1],
    ['zero key version', 1, 'ar', 60, 0],
    ['empty name', 1, '', 60, 1],
    ['zero version', 0, 'ar', 60, 1],
  ])(
    'rejects a wallet method with %s',
    (
      _label: string,
      version: number,
      name: string,
      size: number,
      key: number,
    ) =>
      inRollback(owner, async () => {
        const admin = await staff(owner);
        await rejects(owner, CHECK, WALLET, [
          `w-${tag()}`,
          version,
          name,
          randomBytes(size),
          key,
          admin,
        ]);
      }),
  );

  it('accepts distinct E.164 numbers and rejects equal ones', () =>
    inRollback(owner, async () => {
      const admin = await staff(owner);
      const version = randomInt(1, 2_000_000_000);
      await owner.query(CHANNELS, [
        version,
        '+962790000001',
        '+962790000002',
        admin,
      ]);
      await rejects(owner, UNIQUE, CHANNELS, [
        version,
        '+962790000003',
        '+962790000004',
        admin,
      ]);
      await rejects(owner, CHECK, CHANNELS, [
        version + 1,
        '+962790000001',
        '+962790000001',
        admin,
      ]);
    }));

  it.each([
    ['962790000001', '+962790000002'],
    ['+962790000001', '+0123456789'],
    ['+962 79 000 0001', '+962790000002'],
    ['+96279', '+962790000002'],
  ])('rejects malformed numbers %s and %s', (finance: string, sales: string) =>
    inRollback(owner, async () => {
      const admin = await staff(owner);
      await rejects(owner, CHECK, CHANNELS, [
        randomInt(1, 2_000_000_000),
        finance,
        sales,
        admin,
      ]);
    }),
  );
});

describe('message receipt confirmation triggers (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('records link opens without changing the communication status', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await owner.query(
        'INSERT INTO app.chat_link_events (order_id) VALUES ($1)',
        [d.order],
      );
      await owner.query(
        'INSERT INTO app.chat_link_events (order_id) VALUES ($1)',
        [d.order],
      );
      expect(await communication(owner, d.order)).toBe('ORDER_CREATED');
    }));

  it('confirms a matched message and records the Finance actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.finance);
      await owner.query(CONFIRM, [d.order, true, d.finance]);
      expect(await communication(owner, d.order)).toBe(
        'MESSAGE_MANUALLY_CONFIRMED',
      );
      const { rows } = await owner.query<{ actor_id: string }>(
        `SELECT actor_id FROM app.order_status_events WHERE order_id = $1 AND domain = 'COMMUNICATION' AND to_status = 'MESSAGE_MANUALLY_CONFIRMED'`,
        [d.order],
      );
      expect(rows).toEqual([{ actor_id: d.finance }]);
    }));

  it('sets a contact exception for an unmatched sender', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.finance);
      await owner.query(CONFIRM, [d.order, false, d.finance]);
      expect(await communication(owner, d.order)).toBe('CONTACT_EXCEPTION');
      await owner.query(CONFIRM, [d.order, true, d.finance]);
      expect(await communication(owner, d.order)).toBe(
        'MESSAGE_MANUALLY_CONFIRMED',
      );
    }));

  it('keeps a confirmed order confirmed after an unmatched sender', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.finance);
      await owner.query(CONFIRM, [d.order, true, d.finance]);
      await owner.query(CONFIRM, [d.order, false, d.finance]);
      expect(await communication(owner, d.order)).toBe(
        'MESSAGE_MANUALLY_CONFIRMED',
      );
      const { rows } = await owner.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM app.message_receipt_confirmations WHERE order_id = $1',
        [d.order],
      );
      expect(rows[0].n).toBe(2);
    }));

  it('rejects a second matched confirmation', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.finance);
      await owner.query(CONFIRM, [d.order, true, d.finance]);
      await rejects(owner, UNIQUE, CONFIRM, [d.order, true, d.finance]);
    }));

  it('rejects confirmers without an active Finance role', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      for (const user of [d.sales, d.customer, d.admin]) {
        await actor(owner, user);
        await rejects(owner, INSUFFICIENT_PRIVILEGE, CONFIRM, [
          d.order,
          true,
          user,
        ]);
      }
      await owner.query(
        'UPDATE app.user_roles SET revoked_by = $1, revoked_at = now() WHERE user_id = $2',
        [d.admin, d.finance],
      );
      await actor(owner, d.finance);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, CONFIRM, [
        d.order,
        true,
        d.finance,
      ]);
    }));

  it('rejects a disabled Finance confirmer', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await owner.query(
        `UPDATE app.users SET status = 'DISABLED', updated_at = now() WHERE id = $1`,
        [d.finance],
      );
      await actor(owner, d.finance);
      await owner.query('SAVEPOINT probe');
      await expect(
        owner.query(CONFIRM, [d.order, true, d.finance]),
      ).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
        message: 'confirmer lacks an active finance role',
      });
      await owner.query('ROLLBACK TO SAVEPOINT probe');
    }));

  it('requires the confirmer to be the session actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.admin);
      await rejects(owner, CHECK, CONFIRM, [d.order, true, d.finance]);
      await actor(owner, '');
      await rejects(owner, CHECK, CONFIRM, [d.order, true, d.finance]);
    }));

  it('rejects a confirmation on an order that is not open', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [d.order],
      );
      await actor(owner, d.finance);
      await rejects(owner, CHECK, CONFIRM, [d.order, true, d.finance]);
    }));

  it('stamps the confirmation time itself', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await actor(owner, d.finance);
      const { rows } = await owner.query<{ fresh: boolean }>(
        `INSERT INTO app.message_receipt_confirmations (order_id, sender_phone_matched, confirmed_by, confirmed_at) VALUES ($1, true, $2, now() - interval '1 day') RETURNING confirmed_at = now()::timestamptz(3) AS fresh`,
        [d.order, d.finance],
      );
      expect(rows[0].fresh).toBe(true);
    }));

  it('blocks a direct confirmed status but allows later contact states', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      await rejects(
        owner,
        CHECK,
        `UPDATE app.orders SET communication_status = 'MESSAGE_MANUALLY_CONFIRMED', updated_at = now() WHERE id = $1`,
        [d.order],
      );
      await actor(owner, d.finance);
      await owner.query(CONFIRM, [d.order, true, d.finance]);
      await owner.query(
        `UPDATE app.orders SET communication_status = 'CONTACT_IN_PROGRESS', updated_at = now() WHERE id = $1`,
        [d.order],
      );
      expect(await communication(owner, d.order)).toBe('CONTACT_IN_PROGRESS');
      await rejects(
        owner,
        CHECK,
        `UPDATE app.orders SET communication_status = 'MESSAGE_MANUALLY_CONFIRMED', updated_at = now() WHERE id = $1`,
        [d.order],
      );
    }));
});

describe('store_app communication privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it('rejects wallet methods and channels from staff without the owner role', () =>
    inRollback(app, async () => {
      const admin = await staff(app);
      await actor(app, admin);
      await app.query('SAVEPOINT probe');
      await expect(
        app.query(WALLET, [`w-${tag()}`, 1, 'ar', randomBytes(60), 1, admin]),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await app.query('ROLLBACK TO SAVEPOINT probe');
      await expect(
        app.query(CHANNELS, [
          randomInt(1, 2_000_000_000),
          '+962790000001',
          '+962790000002',
          admin,
        ]),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    }));

  it.each([
    ['UPDATE app.wallet_methods SET active = false'],
    ['DELETE FROM app.wallet_methods'],
    [
      `UPDATE app.contact_channel_policies SET sales_whatsapp_e164 = '+962790000009'`,
    ],
    ['DELETE FROM app.contact_channel_policies'],
    ['UPDATE app.chat_link_events SET opened_at = now()'],
    ['DELETE FROM app.chat_link_events'],
    [
      'UPDATE app.message_receipt_confirmations SET sender_phone_matched = true',
    ],
    ['DELETE FROM app.message_receipt_confirmations'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('message receipt confirmations under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('accepts one of two concurrent matched confirmations', async () => {
    await cleanup.query('BEGIN');
    const d = await desk(cleanup);
    await cleanup.query('COMMIT');
    try {
      await a.query('BEGIN');
      await actor(a, d.finance);
      await a.query(CONFIRM, [d.order, true, d.finance]);
      await b.query('BEGIN');
      await actor(b, d.finance);
      let settled = false;
      const second = b.query(CONFIRM, [d.order, true, d.finance]).then(
        () => {
          settled = true;
          return 'ok';
        },
        (error: { code?: string }) => {
          settled = true;
          return error.code;
        },
      );
      await delay(200);
      expect(settled).toBe(false);
      await a.query('COMMIT');
      expect(await second).toBe(UNIQUE);
      await b.query('ROLLBACK');
      const { rows } = await cleanup.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM app.message_receipt_confirmations WHERE order_id = $1',
        [d.order],
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeDesk(cleanup, d);
    }
  });
});
