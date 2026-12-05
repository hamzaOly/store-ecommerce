import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  createStoreOwner,
  removeStoreOwner,
  type StoreOwner,
} from './owner-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const POLICY = `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by) VALUES ($1, $2, now(), $3)`;
const CLAIM = `INSERT INTO app.transfer_claims (order_id, wallet_method_id, claimed_amount_fils, customer_reference, receipt_object_key, receipt_sha256, receipt_media_type, receipt_size_bytes, recorded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`;
const VERIFY = `INSERT INTO app.wallet_credit_verifications (order_id, wallet_method_id, wallet_code, transaction_reference, amount_fils, credited_at, evidence_object_key, evidence_sha256, evidence_media_type, evidence_size_bytes, claim_id, verified_by) VALUES ($1, $2, $3, $4, $5, now() + $6::interval, 'evidence/test', $7, 'image/png', 10, $8, $9) RETURNING id`;
const WALLET = `INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by) VALUES ($1, $2, 'ar', 'en', $3, $4, 1, now(), $5) RETURNING id`;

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
  phone: string;
  policy: string;
  roles: string[];
  category: string;
  product: string;
  variant: string;
  price: string;
  sku: string;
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

async function desk(client: pg.Client, local = true): Promise<Desk> {
  const t = tag();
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
  const code = `w-${t}`;
  const wallet = await one(client, WALLET, [
    code,
    1,
    true,
    randomBytes(60),
    admin,
  ]);
  return {
    admin,
    finance,
    sales,
    customer,
    phone,
    policy,
    roles,
    category,
    product,
    variant,
    price,
    sku,
    wallet,
    code,
  };
}

async function placeOrder(
  client: pg.Client,
  d: Desk,
  withVersion = true,
): Promise<string> {
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [reference(), d.customer, d.phone, randomBytes(32), `k-${tag()}`, d.policy],
  );
  if (withVersion) {
    const version = await one(
      client,
      `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', 3000) RETURNING id`,
      [order],
    );
    await client.query(
      `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 2, 1500, 3000)`,
      [version, d.variant, d.price, d.sku],
    );
  }
  return order;
}

function credit(
  d: Desk,
  order: string,
  amount: number,
  ref = `TX-${tag()}`,
  offset = '-1 second',
  claim: string | null = null,
  verifier = d.finance,
  wallet = d.wallet,
  code = d.code,
): unknown[] {
  return [
    order,
    wallet,
    code,
    ref,
    amount,
    offset,
    randomBytes(32),
    claim,
    verifier,
  ];
}

async function paymentStatus(
  client: pg.Client,
  order: string,
): Promise<string> {
  const { rows } = await client.query<{ payment_status: string }>(
    'SELECT payment_status FROM app.orders WHERE id = $1',
    [order],
  );
  return rows[0].payment_status;
}

async function removeDesk(
  client: pg.Client,
  d: Desk,
  orders: string[],
): Promise<void> {
  const steps: [string, unknown[]][] = [
    ['DELETE FROM app.sales_link_events WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.sales_handoffs WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.payment_mismatches WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.underpayment_notices WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.financial_postings WHERE order_id = ANY($1) AND reversal_of IS NOT NULL',
      [orders],
    ],
    ['DELETE FROM app.financial_postings WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.wallet_credit_verifications WHERE order_id = ANY($1)',
      [orders],
    ],
    ['DELETE FROM app.transfer_claims WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.order_status_events WHERE order_id = ANY($1)', [orders]],
    [
      'DELETE FROM app.order_items WHERE version_id IN (SELECT id FROM app.order_versions WHERE order_id = ANY($1))',
      [orders],
    ],
    ['DELETE FROM app.order_versions WHERE order_id = ANY($1)', [orders]],
    ['DELETE FROM app.outbox_events WHERE aggregate_id = ANY($1)', [orders]],
    ['DELETE FROM app.orders WHERE id = ANY($1)', [orders]],
    ['DELETE FROM app.order_policies WHERE id = $1', [d.policy]],
    ['DELETE FROM app.user_phones WHERE id = $1', [d.phone]],
    ['DELETE FROM app.variant_prices WHERE id = $1', [d.price]],
    ['DELETE FROM app.product_variants WHERE id = $1', [d.variant]],
    ['DELETE FROM app.products WHERE id = $1', [d.product]],
    ['DELETE FROM app.categories WHERE id = $1', [d.category]],
    ['DELETE FROM app.wallet_methods WHERE code = $1', [d.code]],
    ['DELETE FROM app.user_roles WHERE role_id = ANY($1)', [d.roles]],
    ['DELETE FROM app.roles WHERE id = ANY($1)', [d.roles]],
    [
      'DELETE FROM app.audit_logs WHERE actor_id = ANY($1)',
      [[d.admin, d.finance, d.sales, d.customer]],
    ],
    [
      'DELETE FROM app.users WHERE id = ANY($1)',
      [[d.admin, d.finance, d.sales, d.customer]],
    ],
  ];
  for (const [sql, params] of steps) {
    await client.query(sql, params);
  }
}

describe('payment policy and transfer claim constraints (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('versions payment policies and rejects invalid ones', () =>
    inRollback(owner, async () => {
      const admin = await staff(owner);
      const version = randomInt(1, 2_000_000_000);
      await owner.query(POLICY, [version, 1440, admin]);
      await rejects(owner, UNIQUE, POLICY, [version, 60, admin]);
      await rejects(owner, CHECK, POLICY, [version + 1, 0, admin]);
      await rejects(owner, CHECK, POLICY, [0, 60, admin]);
    }));

  it('records Finance claims with a reference or a receipt', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      const receipt = ['receipts/a', randomBytes(32), 'image/jpeg', 1000];
      await owner.query(CLAIM, [
        order,
        d.wallet,
        3000,
        'REF-1',
        null,
        null,
        null,
        null,
        d.finance,
      ]);
      await owner.query(CLAIM, [
        order,
        d.wallet,
        null,
        null,
        ...receipt,
        d.finance,
      ]);
      const { rows } = await owner.query<{ fresh: boolean }>(
        `SELECT bool_and(recorded_at = now()::timestamptz(3)) AS fresh FROM app.transfer_claims WHERE order_id = $1`,
        [order],
      );
      expect(rows[0].fresh).toBe(true);
    }));

  it.each([
    ['no reference and no receipt', [null, null, null, null, null, null]],
    ['a partial receipt', [null, null, 'receipts/a', null, 'image/jpeg', 1000]],
    [
      'a short receipt hash',
      [null, null, 'receipts/a', randomBytes(31), 'image/jpeg', 1000],
    ],
    [
      'an empty receipt',
      [null, null, 'receipts/a', randomBytes(32), 'image/jpeg', 0],
    ],
    ['a padded reference', [null, ' REF-1', null, null, null, null]],
    ['a zero amount', [0, 'REF-1', null, null, null, null]],
  ])('rejects a claim with %s', (_label: string, fields: unknown[]) =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, CLAIM, [
        order,
        d.wallet,
        ...fields,
        d.finance,
      ]);
    }),
  );

  it('rejects claims from non-Finance staff or another actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const row = (user: string): unknown[] => [
        order,
        d.wallet,
        null,
        'REF-1',
        null,
        null,
        null,
        null,
        user,
      ];
      await actor(owner, d.sales);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, CLAIM, row(d.sales));
      await actor(owner, d.admin);
      await rejects(owner, CHECK, CLAIM, row(d.finance));
    }));
});

describe('wallet credit verification triggers (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('sets PAID_VERIFIED for the exact amount with the Finance actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      const { rows } = await owner.query<{ fresh: boolean }>(
        `${VERIFY.replace('RETURNING id', '')} RETURNING verified_at = now()::timestamptz(3) AS fresh`,
        credit(d, order, 3000),
      );
      expect(rows[0].fresh).toBe(true);
      expect(await paymentStatus(owner, order)).toBe('PAID_VERIFIED');
      const events = await owner.query<{ actor_id: string }>(
        `SELECT actor_id FROM app.order_status_events WHERE order_id = $1 AND domain = 'PAYMENT' AND to_status = 'PAID_VERIFIED'`,
        [order],
      );
      expect(events.rows).toEqual([{ actor_id: d.finance }]);
    }));

  it('sums several transfers from UNDERPAID to PAID_VERIFIED', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      expect(await paymentStatus(owner, order)).toBe('UNDERPAID');
      await owner.query(VERIFY, credit(d, order, 1500));
      expect(await paymentStatus(owner, order)).toBe('UNDERPAID');
      await owner.query(VERIFY, credit(d, order, 500));
      expect(await paymentStatus(owner, order)).toBe('PAID_VERIFIED');
    }));

  it('sets OVERPAID above the order total', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 3001));
      expect(await paymentStatus(owner, order)).toBe('OVERPAID');
    }));

  it('sets REFUND_DUE on a cancelled order without reopening it', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [order],
      );
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 3000));
      const { rows } = await owner.query<{
        status: string;
        payment_status: string;
      }>('SELECT status, payment_status FROM app.orders WHERE id = $1', [
        order,
      ]);
      expect(rows[0]).toEqual({
        status: 'CANCELLED',
        payment_status: 'REFUND_DUE',
      });
    }));

  it('rejects credits on a closed order or an order without a version', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const closed = await placeOrder(owner, d);
      await owner.query(
        `UPDATE app.orders SET status = 'CLOSED', updated_at = now() WHERE id = $1`,
        [closed],
      );
      const bare = await placeOrder(owner, d, false);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, VERIFY, credit(d, closed, 3000));
      await rejects(owner, CHECK, VERIFY, credit(d, bare, 3000));
    }));

  it('never counts one wallet reference twice', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const first = await placeOrder(owner, d);
      const second = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, first, 1000, 'TX-ABC'));
      await rejects(owner, UNIQUE, VERIFY, credit(d, first, 1000, 'TX-ABC'));
      await rejects(owner, UNIQUE, VERIFY, credit(d, second, 1000, 'tx-abc'));
      const other = `w-${tag()}`;
      const otherWallet = await one(owner, WALLET, [
        other,
        1,
        true,
        randomBytes(60),
        d.admin,
      ]);
      await owner.query(
        VERIFY,
        credit(
          d,
          second,
          1000,
          'TX-ABC',
          '-1 second',
          null,
          d.finance,
          otherWallet,
          other,
        ),
      );
    }));

  it('rejects a padded reference or a mismatched wallet code', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, VERIFY, credit(d, order, 1000, ' TX-1'));
      await rejects(
        owner,
        CHECK,
        VERIFY,
        credit(
          d,
          order,
          1000,
          'TX-2',
          '-1 second',
          null,
          d.finance,
          d.wallet,
          'w-other',
        ),
      );
      await rejects(owner, CHECK, VERIFY, credit(d, order, 0));
    }));

  it('rejects a verification with a short evidence hash', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      const row = credit(d, order, 1000);
      row[6] = randomBytes(31);
      await rejects(owner, CHECK, VERIFY, row);
    }));

  it('requires the active latest wallet version', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const next = await one(owner, WALLET, [
        d.code,
        2,
        true,
        randomBytes(60),
        d.admin,
      ]);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, VERIFY, credit(d, order, 1000));
      const retired = await one(owner, WALLET, [
        d.code,
        3,
        false,
        randomBytes(60),
        d.admin,
      ]);
      const at = (wallet: string): unknown[] =>
        credit(
          d,
          order,
          1000,
          `TX-${tag()}`,
          '-1 second',
          null,
          d.finance,
          wallet,
        );
      await rejects(owner, CHECK, VERIFY, at(next));
      await rejects(owner, CHECK, VERIFY, at(retired));
    }));

  it('rejects a future credit time', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await rejects(
        owner,
        CHECK,
        VERIFY,
        credit(d, order, 1000, `TX-${tag()}`, '1 minute'),
      );
    }));

  it('rejects verifiers without an active Finance role or another actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      for (const user of [d.sales, d.admin, d.customer]) {
        await actor(owner, user);
        await rejects(
          owner,
          INSUFFICIENT_PRIVILEGE,
          VERIFY,
          credit(d, order, 1000, `TX-${tag()}`, '-1 second', null, user),
        );
      }
      await actor(owner, d.admin);
      await rejects(owner, CHECK, VERIFY, credit(d, order, 1000));
    }));

  it('rejects a disabled Finance verifier', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await owner.query(
        `UPDATE app.users SET status = 'DISABLED', updated_at = now() WHERE id = $1`,
        [d.finance],
      );
      await actor(owner, d.finance);
      await owner.query('SAVEPOINT probe');
      await expect(
        owner.query(VERIFY, credit(d, order, 1000)),
      ).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
        message: 'verifier lacks an active finance role',
      });
      await owner.query('ROLLBACK TO SAVEPOINT probe');
    }));

  it('links a claim of the same order only', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const other = await placeOrder(owner, d);
      await actor(owner, d.finance);
      const claim = await one(owner, CLAIM, [
        other,
        d.wallet,
        null,
        'REF-1',
        null,
        null,
        null,
        null,
        d.finance,
      ]);
      await rejects(
        owner,
        FOREIGN_KEY,
        VERIFY,
        credit(d, order, 1000, `TX-${tag()}`, '-1 second', claim),
      );
      await owner.query(
        VERIFY,
        credit(d, other, 1000, `TX-${tag()}`, '-1 second', claim),
      );
    }));

  it('lets the application set only early payment states', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const set = `UPDATE app.orders SET payment_status = $2, updated_at = now() WHERE id = $1`;
      for (const status of [
        'AWAITING_TRANSFER',
        'CUSTOMER_CLAIMED_TRANSFER',
        'FINANCE_REVIEW',
        'PAYMENT_EXCEPTION',
      ]) {
        await owner.query(set, [order, status]);
      }
      for (const status of [
        'PAID_VERIFIED',
        'UNDERPAID',
        'OVERPAID',
        'REFUND_DUE',
        'AWAITING_WALLET_INSTRUCTIONS',
      ]) {
        await rejects(owner, CHECK, set, [order, status]);
      }
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      await rejects(owner, CHECK, set, [order, 'FINANCE_REVIEW']);
      expect(await paymentStatus(owner, order)).toBe('UNDERPAID');
    }));
});

describe('store_app payment privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');
  const migrator = connect('store_migrator', 'pg_migrator_password');
  let boss: StoreOwner;

  beforeAll(async () => {
    await app.connect();
    await migrator.connect();
    boss = await createStoreOwner(migrator);
  });

  afterAll(async () => {
    await removeStoreOwner(migrator, boss);
    await migrator.end();
    await app.end();
  });

  it('inserts payment policies as a store owner', () =>
    inRollback(app, async () => {
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        boss.owner,
      ]);
      await app.query(POLICY, [randomInt(1, 2_000_000_000), 1440, boss.owner]);
    }));

  it.each([
    ['UPDATE app.payment_policies SET settlement_window_minutes = 1'],
    ['DELETE FROM app.payment_policies'],
    ['UPDATE app.transfer_claims SET claimed_amount_fils = 1'],
    ['DELETE FROM app.transfer_claims'],
    ['UPDATE app.wallet_credit_verifications SET amount_fils = 1'],
    ['DELETE FROM app.wallet_credit_verifications'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('wallet credit verifications under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  async function settle(
    query: Promise<unknown>,
  ): Promise<{ waiting: () => boolean; result: Promise<string | undefined> }> {
    let done = false;
    const result = query.then(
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
    return { waiting: () => !done, result };
  }

  it('sums two concurrent credits of one order once', async () => {
    await cleanup.query('BEGIN');
    const d = await desk(cleanup);
    const order = await placeOrder(cleanup, d);
    await cleanup.query('COMMIT');
    try {
      await a.query('BEGIN');
      await actor(a, d.finance);
      await a.query(VERIFY, credit(d, order, 1500));
      await b.query('BEGIN');
      await actor(b, d.finance);
      const second = await settle(b.query(VERIFY, credit(d, order, 1500)));
      expect(second.waiting()).toBe(true);
      await a.query('COMMIT');
      expect(await second.result).toBe('ok');
      await b.query('COMMIT');
      expect(await paymentStatus(cleanup, order)).toBe('PAID_VERIFIED');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeDesk(cleanup, d, [order]);
    }
  });

  it('rejects one wallet reference on two orders at once', async () => {
    await cleanup.query('BEGIN');
    const d = await desk(cleanup);
    const first = await placeOrder(cleanup, d);
    const second = await placeOrder(cleanup, d);
    await cleanup.query('COMMIT');
    try {
      await a.query('BEGIN');
      await actor(a, d.finance);
      await a.query(VERIFY, credit(d, first, 1000, 'TX-SAME'));
      await b.query('BEGIN');
      await actor(b, d.finance);
      const competing = await settle(
        b.query(VERIFY, credit(d, second, 1000, 'TX-SAME')),
      );
      expect(competing.waiting()).toBe(true);
      await a.query('COMMIT');
      expect(await competing.result).toBe(UNIQUE);
      await b.query('ROLLBACK');
      const { rows } = await cleanup.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM app.wallet_credit_verifications WHERE wallet_code = $1`,
        [d.code],
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await removeDesk(cleanup, d, [first, second]);
    }
  });
});

const NOTICE = `INSERT INTO app.underpayment_notices (order_id, policy_id, notified_by, deadline_at) VALUES ($1, '00000000-0000-7000-8000-000000000000', $2, now() + interval '1 day') RETURNING id`;
const LINK = `INSERT INTO app.sales_link_events (order_id, opened_by) VALUES ($1, $2)`;

async function followup(
  client: pg.Client,
  order: string,
): Promise<{
  fulfillment: string;
  handoffs: number;
  mismatches: {
    kind: string;
    required: string;
    received: string;
    diff: string;
  }[];
}> {
  const o = await client.query<{ fulfillment_status: string }>(
    'SELECT fulfillment_status FROM app.orders WHERE id = $1',
    [order],
  );
  const h = await client.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM app.sales_handoffs WHERE order_id = $1',
    [order],
  );
  const m = await client.query<{
    kind: string;
    required: string;
    received: string;
    diff: string;
  }>(
    'SELECT kind::text, required_fils::text AS required, received_fils::text AS received, difference_fils::text AS diff FROM app.payment_mismatches WHERE order_id = $1 ORDER BY created_at, id',
    [order],
  );
  return {
    fulfillment: o.rows[0].fulfillment_status,
    handoffs: h.rows[0].n,
    mismatches: m.rows,
  };
}

describe('payment mismatches and sales handoffs (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('records an underpayment without a handoff', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      expect(await followup(owner, order)).toEqual({
        fulfillment: 'WAITING_FINANCE',
        handoffs: 0,
        mismatches: [
          {
            kind: 'UNDERPAID',
            required: '3000',
            received: '1000',
            diff: '-2000',
          },
        ],
      });
    }));

  it('hands off once on payment and records a later overpayment', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 3000));
      expect(await followup(owner, order)).toEqual({
        fulfillment: 'SALES_REVIEW',
        handoffs: 1,
        mismatches: [],
      });
      await owner.query(VERIFY, credit(d, order, 200));
      expect(await followup(owner, order)).toEqual({
        fulfillment: 'SALES_REVIEW',
        handoffs: 1,
        mismatches: [
          { kind: 'OVERPAID', required: '3000', received: '3200', diff: '200' },
        ],
      });
      const events = await owner.query<{ actor_id: string }>(
        `SELECT actor_id FROM app.order_status_events WHERE order_id = $1 AND domain = 'FULFILLMENT' AND to_status = 'SALES_REVIEW'`,
        [order],
      );
      expect(events.rows).toEqual([{ actor_id: d.finance }]);
    }));

  it('hands off and records an overpayment in one credit', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 3500));
      expect(await followup(owner, order)).toEqual({
        fulfillment: 'SALES_REVIEW',
        handoffs: 1,
        mismatches: [
          { kind: 'OVERPAID', required: '3000', received: '3500', diff: '500' },
        ],
      });
    }));

  it('records nothing for a credit on a cancelled order', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await owner.query(
        `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
        [order],
      );
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      expect(await followup(owner, order)).toEqual({
        fulfillment: 'WAITING_FINANCE',
        handoffs: 0,
        mismatches: [],
      });
    }));

  it('starts fulfillment only after a sales handoff', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const set = `UPDATE app.orders SET fulfillment_status = $2, updated_at = now() WHERE id = $1`;
      await rejects(owner, CHECK, set, [order, 'SALES_REVIEW']);
      await rejects(owner, CHECK, set, [order, 'PREPARING']);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 3000));
      await owner.query(set, [order, 'PREPARING']);
      expect((await followup(owner, order)).fulfillment).toBe('PREPARING');
    }));

  it('opens the Sales link only for Finance after a handoff', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, LINK, [order, d.finance]);
      await owner.query(VERIFY, credit(d, order, 3000));
      await owner.query(LINK, [order, d.finance]);
      await rejects(owner, CHECK, LINK, [order, d.sales]);
      await actor(owner, d.sales);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, LINK, [order, d.sales]);
    }));
});

describe('underpayment notices (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  const FUTURE_POLICY = `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by) VALUES ($1, $2, now() + interval '1 day', $3)`;

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('starts the settlement window from the active policy', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      const version = randomInt(1, 1_000_000_000);
      await owner.query(POLICY, [version, 1440, d.admin]);
      await owner.query(FUTURE_POLICY, [version + 1, 60, d.admin]);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      await owner.query(NOTICE, [order, d.finance]);
      const { rows } = await owner.query<{
        minutes: number;
        version: number;
        fresh: boolean;
      }>(
        `SELECT extract(epoch FROM n.deadline_at - n.notified_at)::int / 60 AS minutes, p.version, n.notified_at = now()::timestamptz(3) AS fresh FROM app.underpayment_notices n JOIN app.payment_policies p ON p.id = n.policy_id WHERE n.order_id = $1`,
        [order],
      );
      expect(rows).toEqual([{ minutes: 1440, version, fresh: true }]);
      await rejects(owner, UNIQUE, NOTICE, [order, d.finance]);
    }));

  it('requires an open underpaid order and an active policy', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await actor(owner, d.finance);
      await rejects(owner, CHECK, NOTICE, [order, d.finance]);
      await owner.query(VERIFY, credit(d, order, 1000));
      await owner.query('DELETE FROM app.underpayment_notices');
      await owner.query('DELETE FROM app.payment_policies');
      await rejects(owner, CHECK, NOTICE, [order, d.finance]);
    }));

  it('rejects notices from non-Finance staff or another actor', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const order = await placeOrder(owner, d);
      await owner.query(POLICY, [randomInt(1, 1_000_000_000), 1440, d.admin]);
      await actor(owner, d.finance);
      await owner.query(VERIFY, credit(d, order, 1000));
      await actor(owner, d.sales);
      await rejects(owner, INSUFFICIENT_PRIVILEGE, NOTICE, [order, d.sales]);
      await rejects(owner, CHECK, NOTICE, [order, d.finance]);
    }));
});

describe('payment follow-up rows written outside the triggers (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');
  const MISMATCH = `INSERT INTO app.payment_mismatches (order_id, verification_id, kind, required_fils, received_fils, difference_fils) VALUES ($1, $2, $3, 3000, $4, $5)`;
  const HANDOFF = `INSERT INTO app.sales_handoffs (order_id, verification_id) VALUES ($1, $2)`;

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('rejects inconsistent or duplicate mismatches and handoffs', () =>
    inRollback(owner, async () => {
      const d = await desk(owner);
      const first = await placeOrder(owner, d);
      const second = await placeOrder(owner, d);
      await actor(owner, d.finance);
      const paid = await one(owner, VERIFY, credit(d, first, 3000));
      const partial = await one(owner, VERIFY, credit(d, second, 1000));
      await rejects(owner, CHECK, MISMATCH, [
        second,
        paid,
        'UNDERPAID',
        1000,
        -1000,
      ]);
      await rejects(owner, CHECK, MISMATCH, [
        second,
        paid,
        'OVERPAID',
        1000,
        -2000,
      ]);
      await rejects(owner, UNIQUE, MISMATCH, [
        second,
        partial,
        'UNDERPAID',
        1000,
        -2000,
      ]);
      await rejects(owner, UNIQUE, HANDOFF, [second, paid]);
    }));
});

describe('store_app payment follow-up privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it.each([
    [
      `INSERT INTO app.payment_mismatches (order_id, verification_id, kind, required_fils, received_fils, difference_fils) VALUES (uuidv7(), uuidv7(), 'UNDERPAID', 2, 1, -1)`,
    ],
    [
      'INSERT INTO app.sales_handoffs (order_id, verification_id) VALUES (uuidv7(), uuidv7())',
    ],
    ['UPDATE app.payment_mismatches SET difference_fils = 0'],
    ['DELETE FROM app.payment_mismatches'],
    ['UPDATE app.sales_handoffs SET handed_at = now()'],
    ['DELETE FROM app.sales_handoffs'],
    ['UPDATE app.underpayment_notices SET deadline_at = now()'],
    ['DELETE FROM app.underpayment_notices'],
    ['UPDATE app.sales_link_events SET opened_at = now()'],
    ['DELETE FROM app.sales_link_events'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
