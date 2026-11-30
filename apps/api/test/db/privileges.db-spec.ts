import { readFileSync } from 'node:fs';
import pg from 'pg';

const password = readFileSync('/run/secrets/pg_app_password', 'utf8').trim();

const INSUFFICIENT_PRIVILEGE = '42501';

describe('store_app privileges (db)', () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_app',
      password,
    });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  it('has USAGE but not CREATE on schema app', async () => {
    const { rows } = await client.query<{ usage: boolean; create: boolean }>(
      `SELECT has_schema_privilege('app', 'USAGE') AS usage,
              has_schema_privilege('app', 'CREATE') AS create`,
    );
    expect(rows[0]).toEqual({ usage: true, create: false });
  });

  it('cannot read the Prisma migration history', async () => {
    await expect(
      client.query('SELECT count(*) FROM app._prisma_migrations'),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });

  it('cannot create tables in schema app', async () => {
    await expect(
      client.query('CREATE TABLE app.db_spec_probe (id int)'),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });

  it('gets no EXECUTE on new migrator functions', async () => {
    const { rows } = await client.query<{ acl: string }>(
      `SELECT defaclacl::text AS acl FROM pg_default_acl
        WHERE defaclrole = 'store_migrator'::regrole
          AND defaclnamespace = 0
          AND defaclobjtype = 'f'`,
    );
    expect(rows).toEqual([{ acl: '{store_migrator=X/store_migrator}' }]);
  });
});
