import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { verifyPayment } from './payment-fixture.js';

const CHECK = '23514';
const UNIQUE = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';

const AUDIT = `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`;
const SECURITY = `INSERT INTO app.security_events (event_type, severity, subject_user_id, network_fingerprint, correlation_id, details) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`;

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

async function staff(client: pg.Client): Promise<string> {
  const user = await one(
    client,
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
  );
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [user]);
  return user;
}

function audit(
  actor: string | null,
  overrides: Partial<Record<'kind' | 'entity' | 'action', string>> = {},
  details: unknown = { field: 'status' },
): unknown[] {
  return [
    overrides.kind ?? (actor === null ? 'SERVICE' : 'USER'),
    actor,
    overrides.entity ?? 'refund_request',
    randomUUID(),
    overrides.action ?? 'refund.approve',
    'SUCCEEDED',
    randomUUID(),
    JSON.stringify(details),
  ];
}

function security(
  details: unknown = { reason: 'bad code' },
  fingerprint: Buffer | null = randomBytes(32),
  type = 'auth.otp_failed',
): unknown[] {
  return [
    type,
    'WARNING',
    null,
    fingerprint,
    randomUUID(),
    JSON.stringify(details),
  ];
}

describe('audit logs (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('records user and service actions with the transaction time', () =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      const entry = await one(owner, AUDIT, audit(user));
      await one(owner, AUDIT, audit(null));
      const { rows } = await owner.query<{ fresh: boolean }>(
        'SELECT occurred_at = now()::timestamptz(3) AS fresh FROM app.audit_logs WHERE id = $1',
        [entry],
      );
      expect(rows[0].fresh).toBe(true);
    }));

  it('ties the actor to its kind and the session actor', () =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      const other = await one(
        owner,
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      );
      await rejects(owner, CHECK, AUDIT, audit(null, { kind: 'USER' }));
      await rejects(owner, CHECK, AUDIT, audit(user, { kind: 'SERVICE' }));
      await rejects(owner, CHECK, AUDIT, audit(other));
    }));

  it.each([
    ['an invalid entity type', { entity: 'Refund Request' }],
    ['an invalid action', { action: '1approve' }],
  ])('rejects %s', (_label: string, overrides: Record<string, string>) =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      await rejects(owner, CHECK, AUDIT, audit(user, overrides));
    }),
  );

  it.each([
    ['a non-object', ['status']],
    ['an oversized object', { note: 'x'.repeat(4100) }],
    ['a password key', { password: 'x' }],
    ['a phone key', { phone: 'x' }],
    ['a token key', { token: 'x' }],
  ])('rejects details with %s', (_label: string, details: unknown) =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      await rejects(owner, CHECK, AUDIT, audit(user, {}, details));
    }),
  );

  it('stamps the time itself', () =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      const { rows } = await owner.query<{ fresh: boolean }>(
        `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, occurred_at) VALUES ('USER', $1, 'order', $2, 'order.view', 'SUCCEEDED', $3, now() - interval '1 day') RETURNING occurred_at = now()::timestamptz(3) AS fresh`,
        [user, randomUUID(), randomUUID()],
      );
      expect(rows[0].fresh).toBe(true);
      const event = await owner.query<{ fresh: boolean }>(
        `INSERT INTO app.security_events (event_type, severity, correlation_id, occurred_at) VALUES ('auth.login_failed', 'INFO', $1, now() - interval '1 day') RETURNING occurred_at = now()::timestamptz(3) AS fresh`,
        [randomUUID()],
      );
      expect(event.rows[0].fresh).toBe(true);
    }));

  it('is append-only', () =>
    inRollback(owner, async () => {
      const user = await staff(owner);
      const entry = await one(owner, AUDIT, audit(user));
      await rejects(
        owner,
        CHECK,
        `UPDATE app.audit_logs SET result = 'FAILED' WHERE id = $1`,
        [entry],
      );
    }));
});

describe('security events (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('records minimized security signals', () =>
    inRollback(owner, async () => {
      const event = await one(owner, SECURITY, security());
      await one(owner, SECURITY, security({}, null));
      const { rows } = await owner.query<{ fresh: boolean }>(
        'SELECT occurred_at = now()::timestamptz(3) AS fresh FROM app.security_events WHERE id = $1',
        [event],
      );
      expect(rows[0].fresh).toBe(true);
    }));

  it('rejects raw identifiers, bad types and updates', () =>
    inRollback(owner, async () => {
      await rejects(owner, CHECK, SECURITY, security({}, randomBytes(16)));
      await rejects(owner, CHECK, SECURITY, security({}, null, 'Auth Failed'));
      await rejects(owner, CHECK, SECURITY, security({ otp: '123456' }));
      await rejects(owner, CHECK, SECURITY, security(['x']));
      const event = await one(owner, SECURITY, security());
      await rejects(
        owner,
        CHECK,
        `UPDATE app.security_events SET severity = 'INFO' WHERE id = $1`,
        [event],
      );
    }));
});

describe('store_app audit privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it('appends audit logs and security events', () =>
    inRollback(app, async () => {
      const user = await staff(app);
      await app.query(AUDIT, audit(user));
      await app.query(SECURITY, security());
    }));

  it.each([
    [`UPDATE app.audit_logs SET result = 'FAILED'`],
    ['DELETE FROM app.audit_logs'],
    [`UPDATE app.security_events SET severity = 'INFO'`],
    ['DELETE FROM app.security_events'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

const OUTBOX = `INSERT INTO app.outbox_events (business_key, topic, aggregate_type, aggregate_id, payload, status) VALUES ($1, $2, 'order', $3, $4, 'DELIVERED') RETURNING id`;
const IDEMPOTENCY = `INSERT INTO app.idempotency_records (scope, key, request_hash, status, expires_at) VALUES ($1, $2, $3, 'COMPLETED', now() + interval '1 day') RETURNING id`;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function reference(): string {
  const part = (): string =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      '',
    );
  return `KW-${part()}-${part()}`;
}

async function paidOrder(
  client: pg.Client,
  pay: boolean,
): Promise<{ order: string; reference: string }> {
  const admin = await staff(client);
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
  const ref = reference();
  const order = await one(
    client,
    `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
    [ref, customer, phone, randomBytes(32), `k-${randomUUID()}`, policy],
  );
  if (pay) {
    const t = randomBytes(4).toString('hex');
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
    const variant = await one(
      client,
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'WAREHOUSE', now()) RETURNING id`,
      [product, `SKU-${t.toUpperCase()}`],
    );
    const price = await one(
      client,
      `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
      [variant, admin],
    );
    const version = await one(
      client,
      `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', 1500) RETURNING id`,
      [order],
    );
    await client.query(
      `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 1, 1500, 1500)`,
      [version, variant, price, `SKU-${t.toUpperCase()}`],
    );
    await verifyPayment(client, order, 1500);
  }
  return { order, reference: ref };
}

async function events(
  client: pg.Client,
  order: string,
): Promise<{ topic: string; status: string; payload: unknown }[]> {
  const { rows } = await client.query<{
    topic: string;
    status: string;
    payload: unknown;
  }>(
    'SELECT topic, status::text, payload FROM app.outbox_events WHERE aggregate_id = $1 ORDER BY created_at, id',
    [order],
  );
  return rows;
}

describe('outbox events (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('emits a Finance event for each new order', () =>
    inRollback(owner, async () => {
      const p = await paidOrder(owner, false);
      expect(await events(owner, p.order)).toEqual([
        {
          topic: 'finance.order_created',
          status: 'PENDING',
          payload: { order_id: p.order, reference: p.reference },
        },
      ]);
    }));

  it('emits one Sales event when payment is verified', () =>
    inRollback(owner, async () => {
      const p = await paidOrder(owner, true);
      expect((await events(owner, p.order)).map((e) => e.topic)).toEqual([
        'finance.order_created',
        'sales.order_paid',
      ]);
    }));

  it('forces new events to PENDING and validates them', () =>
    inRollback(owner, async () => {
      const id = randomUUID();
      const key = `test.event:${id}`;
      const event = await one(owner, OUTBOX, [
        key,
        'test.event',
        id,
        JSON.stringify({ id }),
      ]);
      const { rows } = await owner.query<{ status: string; attempts: number }>(
        'SELECT status::text, attempts FROM app.outbox_events WHERE id = $1',
        [event],
      );
      expect(rows[0]).toEqual({ status: 'PENDING', attempts: 0 });
      await rejects(owner, UNIQUE, OUTBOX, [key, 'test.event', id, '{}']);
      await rejects(owner, CHECK, OUTBOX, [`k-${id}`, 'Test', id, '{}']);
      await rejects(owner, CHECK, OUTBOX, [`k2-${id}`, 'test.event', id, '[]']);
      await rejects(owner, CHECK, OUTBOX, [
        `k3-${id}`,
        'test.event',
        id,
        JSON.stringify({ phone: 'x' }),
      ]);
      await rejects(owner, CHECK, OUTBOX, [
        ` k4-${id}`,
        'test.event',
        id,
        '{}',
      ]);
    }));

  it('follows the lease, retry and delivery lifecycle', () =>
    inRollback(owner, async () => {
      const id = randomUUID();
      const event = await one(owner, OUTBOX, [
        `test.event:${id}`,
        'test.event',
        id,
        '{}',
      ]);
      const set = (sql: string): string =>
        `UPDATE app.outbox_events SET ${sql} WHERE id = $1`;
      const lease = set(
        `status = 'LEASED', lease_owner = 'w1', leased_until = now() + interval '1 minute'`,
      );
      await rejects(
        owner,
        CHECK,
        set(`status = 'DELIVERED', delivered_at = now()`),
        [event],
      );
      await rejects(owner, CHECK, set(`status = 'LEASED'`), [event]);
      await owner.query(lease, [event]);
      await rejects(owner, CHECK, set(`status = 'PENDING'`), [event]);
      await owner.query(set(`status = 'PENDING', attempts = attempts + 1`), [
        event,
      ]);
      await owner.query(lease, [event]);
      await owner.query(set(`status = 'FAILED', last_error = 'timeout'`), [
        event,
      ]);
      await owner.query(set(`status = 'PENDING'`), [event]);
      await owner.query(lease, [event]);
      await rejects(owner, CHECK, set(`status = 'DELIVERED'`), [event]);
      await owner.query(set(`status = 'DELIVERED', delivered_at = now()`), [
        event,
      ]);
      await rejects(owner, CHECK, set(`last_error = 'late'`), [event]);
      await rejects(
        owner,
        CHECK,
        set(`status = 'PENDING', attempts = attempts + 1`),
        [event],
      );
    }));

  it('keeps the event identity immutable', () =>
    inRollback(owner, async () => {
      const id = randomUUID();
      const event = await one(owner, OUTBOX, [
        `test.event:${id}`,
        'test.event',
        id,
        '{}',
      ]);
      for (const change of [
        `payload = '{"x": 1}'`,
        `topic = 'test.other'`,
        `business_key = 'x'`,
        `attempts = -1`,
      ]) {
        await rejects(
          owner,
          CHECK,
          `UPDATE app.outbox_events SET ${change} WHERE id = $1`,
          [event],
        );
      }
    }));
});

describe('idempotency records (db)', () => {
  const owner = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await owner.connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it('starts in progress and completes once', () =>
    inRollback(owner, async () => {
      const scope = `user:${randomUUID()}:checkout:v1`;
      const record = await one(owner, IDEMPOTENCY, [
        scope,
        'k1',
        randomBytes(32),
      ]);
      const { rows } = await owner.query<{ status: string }>(
        'SELECT status::text FROM app.idempotency_records WHERE id = $1',
        [record],
      );
      expect(rows[0].status).toBe('IN_PROGRESS');
      await rejects(owner, UNIQUE, IDEMPOTENCY, [scope, 'k1', randomBytes(32)]);
      const done = `UPDATE app.idempotency_records SET status = 'COMPLETED', resource_type = 'order', resource_id = $2, response_code = 201, completed_at = now() WHERE id = $1`;
      await rejects(
        owner,
        CHECK,
        `UPDATE app.idempotency_records SET status = 'COMPLETED', completed_at = now() WHERE id = $1`,
        [record],
      );
      await owner.query(done, [record, randomUUID()]);
      await rejects(owner, CHECK, done, [record, randomUUID()]);
      const failed = await one(owner, IDEMPOTENCY, [
        scope,
        'k2',
        randomBytes(32),
      ]);
      await owner.query(
        `UPDATE app.idempotency_records SET status = 'FAILED', response_code = 409, completed_at = now() WHERE id = $1`,
        [failed],
      );
    }));

  it('keeps the scope, key and request hash immutable', () =>
    inRollback(owner, async () => {
      const record = await one(owner, IDEMPOTENCY, [
        `user:${randomUUID()}:checkout:v1`,
        'k1',
        randomBytes(32),
      ]);
      for (const change of [
        `request_hash = '\\x${'00'.repeat(32)}'`,
        `key = 'other'`,
        `expires_at = now() + interval '9 days'`,
      ]) {
        await rejects(
          owner,
          CHECK,
          `UPDATE app.idempotency_records SET ${change}, status = 'FAILED', completed_at = now() WHERE id = $1`,
          [record],
        );
      }
      await rejects(
        owner,
        CHECK,
        `UPDATE app.idempotency_records SET status = 'IN_PROGRESS' WHERE id = $1`,
        [record],
      );
    }));

  it.each([
    ['a short request hash', 'user:x:checkout:v1', 'k', 31],
    ['a scope with spaces', 'user x', 'k', 32],
    ['a padded key', 'user:x:checkout:v1', ' k', 32],
  ])(
    'rejects a record with %s',
    (_label: string, scope: string, key: string, size: number) =>
      inRollback(owner, async () => {
        await rejects(owner, CHECK, IDEMPOTENCY, [
          scope,
          key,
          randomBytes(size),
        ]);
      }),
  );

  it('rejects an expiry in the past and a half resource reference', () =>
    inRollback(owner, async () => {
      await rejects(
        owner,
        CHECK,
        `INSERT INTO app.idempotency_records (scope, key, request_hash, expires_at) VALUES ('s', 'k', $1, now() - interval '1 second')`,
        [randomBytes(32)],
      );
      const record = await one(owner, IDEMPOTENCY, [
        's:x',
        'k',
        randomBytes(32),
      ]);
      await rejects(
        owner,
        CHECK,
        `UPDATE app.idempotency_records SET status = 'COMPLETED', resource_type = 'order', completed_at = now() WHERE id = $1`,
        [record],
      );
    }));
});

describe('store_app outbox and idempotency privileges (db)', () => {
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await app.connect();
  });

  afterAll(async () => {
    await app.end();
  });

  it('runs the worker and idempotency paths through granted columns', () =>
    inRollback(app, async () => {
      const id = randomUUID();
      const event = await one(app, OUTBOX, [
        `test.event:${id}`,
        'test.event',
        id,
        '{}',
      ]);
      await app.query(
        `UPDATE app.outbox_events SET status = 'LEASED', lease_owner = 'w1', leased_until = now() + interval '1 minute' WHERE id = $1`,
        [event],
      );
      await app.query(
        `UPDATE app.outbox_events SET status = 'DELIVERED', delivered_at = now() WHERE id = $1`,
        [event],
      );
      const record = await one(app, IDEMPOTENCY, [
        's:app',
        'k',
        randomBytes(32),
      ]);
      await app.query(
        `UPDATE app.idempotency_records SET status = 'FAILED', completed_at = now() WHERE id = $1`,
        [record],
      );
    }));

  it.each([
    [`UPDATE app.outbox_events SET payload = '{}'`],
    [`UPDATE app.outbox_events SET business_key = 'x'`],
    ['DELETE FROM app.outbox_events'],
    [`UPDATE app.idempotency_records SET request_hash = NULL`],
    [`UPDATE app.idempotency_records SET expires_at = now()`],
    ['DELETE FROM app.idempotency_records'],
  ])('denies %s', async (sql: string) => {
    await expect(app.query(sql)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('outbox and idempotency under concurrency (db)', () => {
  const a = connect('store_migrator', 'pg_migrator_password');
  const b = connect('store_migrator', 'pg_migrator_password');
  const cleanup = connect('store_migrator', 'pg_migrator_password');

  beforeAll(async () => {
    await Promise.all([a.connect(), b.connect(), cleanup.connect()]);
  });

  afterAll(async () => {
    await Promise.all([a.end(), b.end(), cleanup.end()]);
  });

  async function race(
    first: [string, unknown[]],
    second: [string, unknown[]],
  ): Promise<string | number | undefined> {
    await a.query('BEGIN');
    await a.query(...first);
    await b.query('BEGIN');
    let done = false;
    const result = b.query(...second).then(
      (r) => {
        done = true;
        return r.rowCount ?? undefined;
      },
      (error: { code?: string }) => {
        done = true;
        return error.code;
      },
    );
    await delay(200);
    expect(done).toBe(false);
    await a.query('COMMIT');
    const outcome = await result;
    await b.query('COMMIT').catch(() => undefined);
    return outcome;
  }

  it('leases one event to one worker', async () => {
    const id = randomUUID();
    const event = await one(cleanup, OUTBOX, [
      `test.event:${id}`,
      'test.event',
      id,
      '{}',
    ]);
    const lease = `UPDATE app.outbox_events SET status = 'LEASED', lease_owner = $2, leased_until = now() + interval '1 minute' WHERE id = $1 AND status = 'PENDING'`;
    try {
      expect(await race([lease, [event, 'w1']], [lease, [event, 'w2']])).toBe(
        0,
      );
      const { rows } = await cleanup.query<{ owner: string }>(
        'SELECT lease_owner AS owner FROM app.outbox_events WHERE id = $1',
        [event],
      );
      expect(rows[0].owner).toBe('w1');
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await cleanup.query('DELETE FROM app.outbox_events WHERE id = $1', [
        event,
      ]);
    }
  });

  it('accepts one of two concurrent requests with the same key', async () => {
    const scope = `user:${randomUUID()}:checkout:v1`;
    try {
      expect(
        await race(
          [IDEMPOTENCY, [scope, 'k', randomBytes(32)]],
          [IDEMPOTENCY, [scope, 'k', randomBytes(32)]],
        ),
      ).toBe(UNIQUE);
    } finally {
      await a.query('ROLLBACK').catch(() => undefined);
      await b.query('ROLLBACK').catch(() => undefined);
      await cleanup.query(
        'DELETE FROM app.idempotency_records WHERE scope = $1',
        [scope],
      );
    }
  });
});
