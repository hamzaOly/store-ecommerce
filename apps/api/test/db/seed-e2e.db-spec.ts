import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { seedE2eCustomer } from '../../scripts/seed-e2e-customer.ts';
import { seedE2eStaff } from '../../scripts/seed-e2e-staff.ts';

describe('local test seed (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  const dir = mkdtempSync(join(tmpdir(), 'seed-'));
  const file = join(dir, 'token');

  beforeAll(async () => {
    await db.connect();
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await db.end();
  });

  const latest = async () =>
    (
      await db.query<{ finance: string; sales: string }>(
        `SELECT finance_whatsapp_e164 AS finance, sales_whatsapp_e164 AS sales FROM app.contact_channel_policies WHERE active_from <= clock_timestamp() ORDER BY active_from DESC, version DESC LIMIT 1`,
      )
    ).rows[0];
  const run = async (env: NodeJS.ProcessEnv) => {
    await db.query('BEGIN');
    try {
      const before = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      await seedE2eCustomer(db, file, env);
      const after = await latest();
      const count = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      return {
        added: Number(count.rows[0].n) - Number(before.rows[0].n),
        latest: after,
      };
    } finally {
      await db.query('ROLLBACK');
    }
  };

  it('keeps the synthetic number when the value is empty and leaves another policy alone', async () => {
    await db.query('BEGIN');
    try {
      await db.query(
        `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by)
         VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.contact_channel_policies), '+962790000066', '+962790000067', clock_timestamp(), '00000000-0000-4000-8000-000000000001')`,
      );
      const before = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      await seedE2eCustomer(db, file, { DEV_FINANCE_WHATSAPP_E164: '' });
      await seedE2eCustomer(db, file, {});
      const after = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      expect(after.rows[0].n).toBe(before.rows[0].n);
      expect((await latest()).finance).toBe('+962790000066');
    } finally {
      await db.query('ROLLBACK');
    }
  });

  it('creates the synthetic policy when none exists', async () => {
    await db.query('BEGIN');
    try {
      await db.query('DELETE FROM app.contact_channel_policies');
      await seedE2eCustomer(db, file, {});
      expect(await latest()).toEqual({
        finance: '+962790000001',
        sales: '+962790000002',
      });
    } finally {
      await db.query('ROLLBACK');
    }
  });

  it('puts a valid number into a new latest policy and leaves older ones', async () => {
    const number = `+96279${(1_000_000 + (randomBytes(2).readUInt16BE() % 8_000_000)).toString()}`;
    const result = await run({ DEV_FINANCE_WHATSAPP_E164: number });
    expect(result.latest).toEqual({ finance: number, sales: '+962790000002' });
    expect(result.added).toBe(1);
    const after = await latest();
    expect(after.finance).not.toBe(number);
  });

  it('ignores policies that are not in force yet', async () => {
    await db.query('BEGIN');
    try {
      await db.query(
        `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by)
         VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.contact_channel_policies), '+962790000055', '+962790000056', clock_timestamp() + interval '1 day', '00000000-0000-4000-8000-000000000001')`,
      );
      const before = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      await seedE2eCustomer(db, file, {
        DEV_FINANCE_WHATSAPP_E164: '+962790000057',
      });
      const after = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      expect(Number(after.rows[0].n) - Number(before.rows[0].n)).toBe(1);
      expect((await latest()).finance).toBe('+962790000057');
    } finally {
      await db.query('ROLLBACK');
    }
  });

  it('does not add a policy when the latest one already has the number', async () => {
    await db.query('BEGIN');
    try {
      await seedE2eCustomer(db, file, {
        DEV_FINANCE_WHATSAPP_E164: '+962790000077',
      });
      const first = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      await seedE2eCustomer(db, file, {
        DEV_FINANCE_WHATSAPP_E164: '+962790000077',
      });
      const second = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.contact_channel_policies',
      );
      expect(second.rows[0].n).toBe(first.rows[0].n);
      expect((await latest()).finance).toBe('+962790000077');
    } finally {
      await db.query('ROLLBACK');
    }
  });

  it('refuses a bad value before touching the database', async () => {
    await db.query('BEGIN');
    try {
      const before = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.user_sessions',
      );
      await expect(
        seedE2eCustomer(db, file, {
          DEV_FINANCE_WHATSAPP_E164: 'not-a-number',
        }),
      ).rejects.toThrow('DEV_FINANCE_WHATSAPP_E164 must be an E.164 number');
      const after = await db.query<{ n: string }>(
        'SELECT count(*) AS n FROM app.user_sessions',
      );
      expect(after.rows[0].n).toBe(before.rows[0].n);
    } finally {
      await db.query('ROLLBACK');
    }
  });

  it('writes the session token to a private file', async () => {
    await run({});
    const mode = statSync(file).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(readFileSync(file, 'utf8')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it.each(['FINANCE', 'SALES'] as const)(
    'writes a %s staff session with that role only',
    async (family) => {
      await db.query('BEGIN');
      try {
        await seedE2eStaff(db, file, family);
        const token = readFileSync(file, 'utf8');
        expect(statSync(file).mode & 0o777).toBe(0o600);
        const row = await db.query<{ family: string; audience: string }>(
          `SELECT r.family::text AS family, s.audience::text AS audience
             FROM app.user_sessions s
             JOIN app.user_roles ur ON ur.user_id = s.user_id
             JOIN app.roles r ON r.id = ur.role_id
            WHERE s.token_hash = $1`,
          [createHash('sha256').update(token).digest()],
        );
        expect(row.rows).toEqual([{ family, audience: 'STAFF' }]);
      } finally {
        await db.query('ROLLBACK');
      }
    },
  );

  it('writes a staff owner session that opens a staff route, and nothing else', async () => {
    await db.query('BEGIN');
    try {
      await seedE2eStaff(db, file);
      const token = readFileSync(file, 'utf8');
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const hash = createHash('sha256').update(token).digest();
      const row = await db.query<{ family: string; audience: string }>(
        `SELECT r.family::text AS family, s.audience::text AS audience
           FROM app.user_sessions s
           JOIN app.user_roles ur ON ur.user_id = s.user_id
           JOIN app.roles r ON r.id = ur.role_id
          WHERE s.token_hash = $1`,
        [hash],
      );
      expect(row.rows).toEqual([{ family: 'STORE_OWNER', audience: 'STAFF' }]);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
