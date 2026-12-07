import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { devNumbers } from './dev-finance-number.ts';
import { seedE2eStaff } from './seed-e2e-staff.ts';

const SECRET = '/run/secrets/pg_migrator_password';
const SYSTEM = '00000000-0000-4000-8000-000000000001';

async function absent(client: pg.Client, table: string): Promise<boolean> {
  const { rows } = await client.query<{ n: string }>(
    `SELECT count(*) AS n FROM app.${table}`,
  );
  return Number(rows[0]?.n ?? 0) === 0;
}

export async function seedE2eCustomer(
  client: pg.Client,
  tokenFile: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const numbers = devNumbers(env.DEV_FINANCE_WHATSAPP_E164);
  await client.query(`SELECT set_config('app.actor_id', $1, false)`, [SYSTEM]);
  if (await absent(client, 'order_policies')) {
    await client.query(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES (1, 15, 30, 2, 50, now() - interval '1 minute', $1)`,
      [SYSTEM],
    );
  }
  if (await absent(client, 'payment_policies')) {
    await client.query(
      `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by)
       VALUES (1, 420, now() - interval '1 minute', $1)`,
      [SYSTEM],
    );
  }
  const latest = await client.query<{ number: string }>(
    `SELECT finance_whatsapp_e164 AS number FROM app.contact_channel_policies
      WHERE active_from <= clock_timestamp()
      ORDER BY active_from DESC, version DESC LIMIT 1`,
  );
  const current = latest.rows[0]?.number;
  if (
    current === undefined ||
    (numbers.custom && current !== numbers.finance)
  ) {
    await client.query(
      `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.contact_channel_policies), $1, $2, clock_timestamp(), $3)`,
      [numbers.finance, numbers.sales, SYSTEM],
    );
  }
  const user = await client.query<{ id: string }>(
    `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
  );
  const id = user.rows[0]?.id ?? '';
  await client.query(
    `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at)
     VALUES ($1, $2, 1, $3, 1, now())`,
    [id, randomBytes(40), randomBytes(32)],
  );
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at)
     VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '2 hours')`,
    [id, createHash('sha256').update(token).digest()],
  );
  writeFileSync(tokenFile, token, { mode: 0o600 });
}

async function main(): Promise<void> {
  const file = process.argv[3];
  if (process.argv[2] !== '--synthetic' || file === undefined) {
    throw new Error(
      'usage: --synthetic <token-file> [staff-token-file [finance-token-file sales-token-file]]',
    );
  }
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    await seedE2eCustomer(client, file);
    console.log('synthetic customer session written');
    const staffFile = process.argv[4];
    if (staffFile !== undefined) {
      await seedE2eStaff(client, staffFile);
      console.log('synthetic staff session written');
    }
    const [financeFile, salesFile] = process.argv.slice(5);
    if (financeFile !== undefined && salesFile !== undefined) {
      await seedE2eStaff(client, financeFile, 'FINANCE');
      await seedE2eStaff(client, salesFile, 'SALES');
      console.log('synthetic finance and sales sessions written');
    }
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(`FAIL: ${(error as Error).message}`);
    process.exitCode = 1;
  });
}
