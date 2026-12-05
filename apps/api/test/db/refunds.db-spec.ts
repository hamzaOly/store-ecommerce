import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { verifyPayment, type Payment } from './payment-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const POLICY = `INSERT INTO app.refund_policies (version, owner_approval_threshold_fils, active_from, created_by) VALUES ($1, $2, now(), $3)`;
const REQUEST = `INSERT INTO app.refund_requests (order_id, request_key, amount_fils, reason, requested_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`;
const APPROVE = `INSERT INTO app.refund_approvals (request_id, kind, approved_by) VALUES ($1, $2, $3)`;
const EXECUTE = `INSERT INTO app.refund_executions (request_id, outcome, wallet_method_id, wallet_code, outbound_reference, evidence_object_key, evidence_sha256, executed_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;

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
  return `KW-${part()}-${part()}`;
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

async function actor(client: pg.Client, user: string): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [user]);
}

async function staff(client: pg.Client): Promise<string> {
  return one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
}

type Till = {
  admin: string;
  financeA: string;
  financeB: string;
  sales: string;
  owner: string;
  customer: string;
  phone: string;
  policy: string;
  roles: string[];
  category: string;
  product: string;
  variant: string;
  price: string;
  order: string;
  payment: Payment;
  wallet: string;
  code: string;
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

async function till(client: pg.Client): Promise<Till> {
  const t = tag();
  const admin = await staff(client);
  await actor(client, admin);
  const financeA = await staff(client);
  const financeB = await staff(client);
  const sales = await staff(client);
  const owner = await staff(client);
  const roles = [
    await grantRole(client, financeA, 'FINANCE', admin),
    await grantRole(client, financeB, 'FINANCE', admin),
    await grantRole(client, sales, 'SALES', admin),
    await grantRole(client, owner, 'STORE_OWNER', admin),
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
  const category = await one(
    client,
    `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
    [`c-${t}`],
  );
  const product = await one(
    client,
    `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
    [category, `p-${t}`],
  );
  const sku = `SKU-${t.toUpperCase()}`;
  const variant = await one(
    client,
    `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
    [product, sku],
  );
  const price = await one(
    client,
    `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
    [variant, admin],
  );
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), customer, phone, randomBytes(32), `k-${t}`, policy],
  );
  const version = await one(
    client,
    `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', 3000) RETURNING id`,
    [order],
  );
  await client.query(
    `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 2, 1500, 3000)`,
    [version, variant, price, sku],
  );
  const payment = await verifyPayment(client, order, 3000);
  const { rows } = await client.query<{ code: string }>(
    'SELECT code FROM app.wallet_methods WHERE id = $1',
    [payment.wallet],
  );
  await actor(client, financeA);
  return {
    admin,
    financeA,
    financeB,
    sales,
    owner,
    customer,
    phone,
    policy,
    roles,
    category,
    product,
    variant,
    price,
    order,
    payment,
    wallet: payment.wallet,
    code: rows[0].code,
  };
}

async function status(client: pg.Client, request: string): Promise<string> {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status::text FROM app.refund_requests WHERE id = $1',
    [request],
  );
  return rows[0].status;
}

async function requested(
  client: pg.Client,
  c: Till,
  amount: number,
  reason = 'OVERPAYMENT',
  by = c.financeA,
): Promise<string> {
  await actor(client, by);
  return one(client, REQUEST, [c.order, `rk-${tag()}`, amount, reason, by]);
}

async function approved(
  client: pg.Client,
  c: Till,
  amount: number,
): Promise<string> {
  const request = await requested(client, c, amount);
  await actor(client, c.financeB);
  await client.query(APPROVE, [request, 'FINANCE', c.financeB]);
  if ((await status(client, request)) === 'OWNER_APPROVAL_REQUIRED') {
    await actor(client, c.owner);
    await client.query(APPROVE, [request, 'OWNER', c.owner]);
  }
  await actor(client, c.financeA);
  return request;
}

function execution(
  c: Till,
  request: string,
  outcome: string,
  ref: string | null,
  evidence: boolean,
): unknown[] {
  return [
    request,
    outcome,
    ref === null ? null : c.wallet,
    ref === null ? null : c.code,
    ref,
    evidence ? 'refunds/proof' : null,
    evidence ? randomBytes(32) : null,
    c.financeA,
  ];
}

describe('refund requests (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('versions refund policies with a positive threshold', () =>
    inRollback(owner, async () => {
      const admin = await staff(owner);
      const version = randomInt(1, 1_000_000_000);
      await owner.query(POLICY, [version, 1500, admin]);
      await rejects(owner, UNIQUE, POLICY, [version, 2000, admin]);
      await rejects(owner, CHECK, POLICY, [version + 1, 0, admin]);
      await rejects(owner, CHECK, POLICY, [0, 1500, admin]);
    }));

  it('requires Owner approval when no refund policy is active', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await requested(owner, c, 100);
      const { rows } = await owner.query<{
        status: string;
        required: boolean;
        policy: string | null;
      }>(
        'SELECT status::text, owner_approval_required AS required, policy_id AS policy FROM app.refund_requests WHERE id = $1',
        [request],
      );
      expect(rows[0]).toEqual({
        status: 'REQUESTED',
        required: true,
        policy: null,
      });
    }));

  it('applies the threshold to the cumulative refunds of the order', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await owner.query(POLICY, [randomInt(1, 1_000_000_000), 1500, c.admin]);
      const required = async (request: string): Promise<boolean> => {
        const { rows } = await owner.query<{ r: boolean }>(
          'SELECT owner_approval_required AS r FROM app.refund_requests WHERE id = $1',
          [request],
        );
        return rows[0].r;
      };
      expect(await required(await requested(owner, c, 1000))).toBe(false);
      expect(await required(await requested(owner, c, 1000))).toBe(true);
    }));

  it('keeps requests within the verified credits', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await requested(owner, c, 2000);
      await rejects(owner, CHECK, REQUEST, [
        c.order,
        `rk-${tag()}`,
        1001,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await requested(owner, c, 1000);
      await rejects(owner, CHECK, REQUEST, [
        c.order,
        `rk-${tag()}`,
        1,
        'OVERPAYMENT',
        c.financeA,
      ]);
    }));

  it('releases capacity when a refund fails', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await approved(owner, c, 3000);
      await owner.query(EXECUTE, execution(c, request, 'FAILED', null, false));
      await requested(owner, c, 3000);
    }));

  it('limits who may request a refund', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await requested(owner, c, 100, 'SUPPLIER_SHORTAGE', c.sales);
      await actor(owner, c.sales);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, REQUEST, [
        c.order,
        `rk-${tag()}`,
        100,
        'OVERPAYMENT',
        c.sales,
      ]);
      await actor(owner, c.owner);
      await rejects(owner, CHECK, REQUEST, [
        c.order,
        `rk-${tag()}`,
        100,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await actor(owner, c.financeA);
      await owner.query(REQUEST, [
        c.order,
        'rk-same',
        100,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await rejects(owner, UNIQUE, REQUEST, [
        c.order,
        'rk-same',
        100,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await rejects(owner, CHECK, REQUEST, [
        c.order,
        ' rk-x',
        100,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await rejects(owner, CHECK, REQUEST, [
        c.order,
        `rk-${tag()}`,
        0,
        'OVERPAYMENT',
        c.financeA,
      ]);
    }));

  it('rejects direct changes to a refund request', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await requested(owner, c, 100);
      await rejects(
        owner,
        CHECK,
        `UPDATE app.refund_requests SET status = 'VERIFIED_COMPLETE' WHERE id = $1`,
        [request],
      );
      await rejects(
        owner,
        CHECK,
        'UPDATE app.refund_requests SET amount_fils = 1 WHERE id = $1',
        [request],
      );
    }));
});

describe('refund approvals (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('needs Finance then Owner approval above the threshold', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await requested(owner, c, 500);
      await actor(owner, c.owner);
      await rejects(owner, CHECK, APPROVE, [request, 'OWNER', c.owner]);
      await actor(owner, c.financeA);
      await rejects(owner, CHECK, APPROVE, [request, 'FINANCE', c.financeA]);
      await actor(owner, c.sales);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, APPROVE, [
        request,
        'FINANCE',
        c.sales,
      ]);
      await actor(owner, c.financeB);
      await owner.query(APPROVE, [request, 'FINANCE', c.financeB]);
      expect(await status(owner, request)).toBe('OWNER_APPROVAL_REQUIRED');
      await rejects(owner, INSUFFICIENT_PRIVILEGE, APPROVE, [
        request,
        'OWNER',
        c.financeB,
      ]);
      await actor(owner, c.owner);
      await owner.query(APPROVE, [request, 'OWNER', c.owner]);
      expect(await status(owner, request)).toBe('APPROVED_OWNER');
      await rejects(owner, CHECK, APPROVE, [request, 'OWNER', c.owner]);
    }));

  it('needs only Finance approval under the threshold', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await owner.query(POLICY, [randomInt(1, 1_000_000_000), 1500, c.admin]);
      const request = await requested(owner, c, 500);
      await actor(owner, c.financeB);
      await owner.query(APPROVE, [request, 'FINANCE', c.financeB]);
      expect(await status(owner, request)).toBe('APPROVED_FINANCE');
      await rejects(owner, CHECK, APPROVE, [request, 'FINANCE', c.financeB]);
      await actor(owner, c.owner);
      await rejects(owner, CHECK, APPROVE, [request, 'OWNER', c.owner]);
    }));

  it('rejects owner approval by the requester', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await grantRole(owner, c.owner, 'FINANCE', c.admin);
      const request = await requested(owner, c, 500, 'OVERPAYMENT', c.owner);
      await actor(owner, c.financeB);
      await owner.query(APPROVE, [request, 'FINANCE', c.financeB]);
      expect(await status(owner, request)).toBe('OWNER_APPROVAL_REQUIRED');
      await actor(owner, c.owner);
      await owner.query('SAVEPOINT probe');
      await expect(
        owner.query(APPROVE, [request, 'OWNER', c.owner]),
      ).rejects.toMatchObject({
        code: CHECK,
        message: 'requester cannot approve own refund',
      });
      await owner.query('ROLLBACK TO SAVEPOINT probe');
      expect(await status(owner, request)).toBe('OWNER_APPROVAL_REQUIRED');
    }));
});

describe('refund executions (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('executes only approved refunds and completes them with proof', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const pending = await requested(owner, c, 100);
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, pending, 'TRANSFER_SENT', 'OUT-0', false),
      );
      const request = await approved(owner, c, 200);
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', 'OUT-1', true),
      );
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'TRANSFER_SENT', null, false),
      );
      await owner.query(
        EXECUTE,
        execution(c, request, 'TRANSFER_SENT', 'OUT-1', false),
      );
      expect(await status(owner, request)).toBe('TRANSFER_SENT');
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', 'OUT-2', true),
      );
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', null, false),
      );
      await owner.query(
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', null, true),
      );
      expect(await status(owner, request)).toBe('VERIFIED_COMPLETE');
      for (const outcome of ['FAILED', 'UNKNOWN', 'VERIFIED_COMPLETE']) {
        await rejects(
          owner,
          CHECK,
          EXECUTE,
          execution(c, request, outcome, null, true),
        );
      }
    }));

  it('settles an unknown outcome with a reference and proof', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await approved(owner, c, 300);
      await owner.query(EXECUTE, execution(c, request, 'UNKNOWN', null, false));
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'TRANSFER_SENT', 'OUT-3', false),
      );
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', null, true),
      );
      await owner.query(
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', 'OUT-3', true),
      );
      expect(await status(owner, request)).toBe('VERIFIED_COMPLETE');
    }));

  it('rejects a failed outcome with a reference and a reused reference', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const first = await approved(owner, c, 100);
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, first, 'FAILED', 'OUT-4', false),
      );
      await owner.query(
        EXECUTE,
        execution(c, first, 'TRANSFER_SENT', 'OUT-5', false),
      );
      const second = await approved(owner, c, 100);
      await rejects(
        owner,
        UNIQUE,
        EXECUTE,
        execution(c, second, 'TRANSFER_SENT', 'out-5', false),
      );
      await rejects(
        owner,
        CHECK,
        EXECUTE,
        execution(c, second, 'TRANSFER_SENT', ' OUT-6', false),
      );
      const half = execution(c, second, 'TRANSFER_SENT', 'OUT-7', false);
      half[3] = null;
      await rejects(owner, CHECK, EXECUTE, half);
      const proof = execution(c, second, 'TRANSFER_SENT', 'OUT-8', true);
      proof[6] = randomBytes(31);
      await rejects(owner, CHECK, EXECUTE, proof);
    }));

  it('limits execution to Finance', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await approved(owner, c, 100);
      await actor(owner, c.owner);
      const row = execution(c, request, 'TRANSFER_SENT', 'OUT-9', false);
      row[7] = c.owner;
      await rejects(owner, INSUFFICIENT_PRIVILEGE, EXECUTE, row);
    }));
});

describe('store_app refund privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it.each([
    ['UPDATE app.refund_policies SET owner_approval_threshold_fils = 1'],
    ['DELETE FROM app.refund_policies'],
    [`UPDATE app.refund_requests SET status = 'VERIFIED_COMPLETE'`],
    ['DELETE FROM app.refund_requests'],
    ['UPDATE app.refund_approvals SET approved_by = NULL'],
    ['DELETE FROM app.refund_approvals'],
    [`UPDATE app.refund_executions SET outcome = 'FAILED'`],
    ['DELETE FROM app.refund_executions'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

async function removeTill(client: pg.Client, c: Till): Promise<void> {
  const users = [
    c.admin,
    c.financeA,
    c.financeB,
    c.sales,
    c.owner,
    c.customer,
    c.payment.finance,
    c.payment.granter,
  ];
  const steps: [string, unknown[]][] = [
    [
      'DELETE FROM app.financial_postings WHERE order_id = $1 AND reversal_of IS NOT NULL',
      [c.order],
    ],
    ['DELETE FROM app.financial_postings WHERE order_id = $1', [c.order]],
    [
      'DELETE FROM app.refund_executions WHERE request_id IN (SELECT id FROM app.refund_requests WHERE order_id = $1)',
      [c.order],
    ],
    [
      'DELETE FROM app.refund_approvals WHERE request_id IN (SELECT id FROM app.refund_requests WHERE order_id = $1)',
      [c.order],
    ],
    ['DELETE FROM app.refund_requests WHERE order_id = $1', [c.order]],
    ['DELETE FROM app.sales_handoffs WHERE order_id = $1', [c.order]],
    ['DELETE FROM app.payment_mismatches WHERE order_id = $1', [c.order]],
    [
      'DELETE FROM app.wallet_credit_verifications WHERE order_id = $1',
      [c.order],
    ],
    ['DELETE FROM app.order_status_events WHERE order_id = $1', [c.order]],
    [
      'DELETE FROM app.order_items WHERE version_id IN (SELECT id FROM app.order_versions WHERE order_id = $1)',
      [c.order],
    ],
    ['DELETE FROM app.order_versions WHERE order_id = $1', [c.order]],
    ['DELETE FROM app.outbox_events WHERE aggregate_id = $1', [c.order]],
    ['DELETE FROM app.orders WHERE id = $1', [c.order]],
    ['DELETE FROM app.order_policies WHERE id = $1', [c.policy]],
    ['DELETE FROM app.user_phones WHERE id = $1', [c.phone]],
    ['DELETE FROM app.variant_prices WHERE id = $1', [c.price]],
    ['DELETE FROM app.product_variants WHERE id = $1', [c.variant]],
    ['DELETE FROM app.products WHERE id = $1', [c.product]],
    ['DELETE FROM app.categories WHERE id = $1', [c.category]],
    ['DELETE FROM app.wallet_methods WHERE id = $1', [c.wallet]],
    [
      'DELETE FROM app.user_roles WHERE role_id = ANY($1)',
      [[...c.roles, c.payment.role]],
    ],
    [
      'DELETE FROM app.roles WHERE id = ANY($1)',
      [[...c.roles, c.payment.role]],
    ],
    ['DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [users]],
    ['DELETE FROM app.users WHERE id = ANY($1)', [users]],
  ];
  for (const [sql, params] of steps) {
    await client.query(sql, params);
  }
}

describe('refund requests under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  it('never lets two concurrent requests exceed the credits', async () => {
    await cleanup.query('BEGIN');
    const c = await till(cleanup);
    await cleanup.query('COMMIT');
    try {
      await a.query('BEGIN');
      await actor(a, c.financeA);
      await a.query(REQUEST, [
        c.order,
        'rk-a',
        2000,
        'OVERPAYMENT',
        c.financeA,
      ]);
      await b.query('BEGIN');
      await actor(b, c.financeA);
      let done = false;
      const second = b
        .query(REQUEST, [c.order, 'rk-b', 2000, 'OVERPAYMENT', c.financeA])
        .then(
          () => {
            done = true;
            return 'ok';
          },
          (error: { code?: string }) => {
            done = true;
            return error.code;
          },
        );
      await delay(200);
      expect(done).toBe(false);
      await a.query('COMMIT');
      expect(await second).toBe(CHECK);
      await b.query('ROLLBACK');
      const { rows } = await cleanup.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM app.refund_requests WHERE order_id = $1',
        [c.order],
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeTill(cleanup, c);
    }
  });
});

const EXPENSE = `INSERT INTO app.financial_postings (posting_key, kind, amount_fils, order_id, description, evidence_object_key, evidence_sha256, recorded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`;
const REVERSE = `INSERT INTO app.financial_postings (posting_key, kind, amount_fils, reversal_of, description, recorded_by) VALUES ($1, 'STORE_EXPENSE', 1, $2, $3, $4) RETURNING id`;
const COST = `INSERT INTO app.product_costs (variant_id, cost_fils, currency, valid_from, created_by) VALUES ($1, $2, $3, now(), $4)`;

async function ledger(
  client: pg.Client,
  order: string,
): Promise<{ kind: string; amount: string }[]> {
  const { rows } = await client.query<{ kind: string; amount: string }>(
    'SELECT kind::text, amount_fils::text AS amount FROM app.financial_postings WHERE order_id = $1 ORDER BY created_at, id',
    [order],
  );
  return rows;
}

function expense(c: Till, key = `exp-${tag()}`, amount = -750): unknown[] {
  return [
    key,
    'STORE_EXPENSE',
    amount,
    c.order,
    'Carrier return fee',
    'expenses/fee',
    randomBytes(32),
    c.financeA,
  ];
}

describe('financial postings (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('posts a receipt for each verified credit', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      expect(await ledger(owner, c.order)).toEqual([
        { kind: 'CUSTOMER_RECEIPT', amount: '3000' },
      ]);
      const { rows } = await owner.query<{ recorder: string; key: string }>(
        `SELECT recorded_by AS recorder, posting_key AS key FROM app.financial_postings WHERE order_id = $1`,
        [c.order],
      );
      expect(rows[0].recorder).toBe(c.payment.finance);
      expect(rows[0].key.startsWith('receipt:')).toBe(true);
    }));

  it('posts a refund once when it is verified complete', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const request = await approved(owner, c, 500);
      await owner.query(
        EXECUTE,
        execution(c, request, 'TRANSFER_SENT', 'OUT-L1', false),
      );
      expect(await ledger(owner, c.order)).toHaveLength(1);
      await owner.query(
        EXECUTE,
        execution(c, request, 'VERIFIED_COMPLETE', null, true),
      );
      expect(await ledger(owner, c.order)).toEqual([
        { kind: 'CUSTOMER_RECEIPT', amount: '3000' },
        { kind: 'CUSTOMER_REFUND', amount: '-500' },
      ]);
      const { rows } = await owner.query<{ balance: string }>(
        'SELECT sum(amount_fils)::text AS balance FROM app.financial_postings WHERE order_id = $1',
        [c.order],
      );
      expect(rows[0].balance).toBe('2500');
    }));

  it('accepts manual store expenses from Finance only', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await owner.query(EXPENSE, expense(c, 'exp-1'));
      await rejects(owner, UNIQUE, EXPENSE, expense(c, 'exp-1'));
      await rejects(owner, CHECK, EXPENSE, expense(c, ' exp-2'));
      await rejects(owner, CHECK, EXPENSE, expense(c, `exp-${tag()}`, 750));
      const receipt = expense(c);
      receipt[1] = 'CUSTOMER_RECEIPT';
      receipt[2] = 750;
      await rejects(owner, CHECK, EXPENSE, receipt);
      const bare = expense(c);
      bare[5] = null;
      bare[6] = null;
      await rejects(owner, CHECK, EXPENSE, bare);
      const short = expense(c);
      short[6] = randomBytes(31);
      await rejects(owner, CHECK, EXPENSE, short);
      await actor(owner, c.sales);
      const sales = expense(c);
      sales[7] = c.sales;
      await rejects(owner, INSUFFICIENT_PRIVILEGE, EXPENSE, sales);
    }));

  it('corrects postings only through one reversal', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      const original = await one(owner, EXPENSE, expense(c));
      const reversal = await one(owner, REVERSE, [
        `rev-${tag()}`,
        original,
        'Entered twice',
        c.financeA,
      ]);
      const { rows } = await owner.query<{ kind: string; amount: string }>(
        'SELECT kind::text, amount_fils::text AS amount FROM app.financial_postings WHERE id = $1',
        [reversal],
      );
      expect(rows[0]).toEqual({ kind: 'STORE_EXPENSE', amount: '750' });
      await rejects(owner, UNIQUE, REVERSE, [
        `rev-${tag()}`,
        original,
        'Again',
        c.financeA,
      ]);
      await rejects(owner, CHECK, REVERSE, [
        `rev-${tag()}`,
        reversal,
        'Reverse the reversal',
        c.financeA,
      ]);
      const other = await one(owner, EXPENSE, expense(c));
      await rejects(owner, CHECK, REVERSE, [
        `rev-${tag()}`,
        other,
        null,
        c.financeA,
      ]);
      await rejects(
        owner,
        CHECK,
        'UPDATE app.financial_postings SET amount_fils = -1 WHERE id = $1',
        [original],
      );
    }));

  it('records product costs in positive KWD fils', () =>
    inRollback(owner, async () => {
      const c = await till(owner);
      await owner.query(COST, [c.variant, 900, 'KWD', c.admin]);
      await rejects(owner, CHECK, COST, [c.variant, 0, 'KWD', c.admin]);
      await rejects(owner, CHECK, COST, [c.variant, 900, 'USD', c.admin]);
    }));
});

describe('store_app ledger privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it.each([
    ['UPDATE app.financial_postings SET amount_fils = 1'],
    ['DELETE FROM app.financial_postings'],
    ['UPDATE app.product_costs SET cost_fils = 1'],
    ['DELETE FROM app.product_costs'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
