import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const CHECK = '23514';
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
