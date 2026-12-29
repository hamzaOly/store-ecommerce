import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { assertDevelopment } from './dev-staff.ts';

const SYSTEM = '00000000-0000-4000-8000-000000000001';
const SECRET = '/run/secrets/pg_migrator_password';
const ROOTS = ['products', 'carts', 'orders'];

export const WIPED = new Set([
  'cart_items',
  'carts',
  'chat_link_events',
  'financial_postings',
  'fulfillment_allocations',
  'inventory',
  'late_payment_returns',
  'message_receipt_confirmations',
  'online_payments',
  'order_delivery_locations',
  'order_fulfillment_groups',
  'order_items',
  'order_status_events',
  'order_versions',
  'orders',
  'payment_mismatches',
  'product_costs',
  'product_images',
  'product_variants',
  'products',
  'refund_approvals',
  'refund_executions',
  'refund_requests',
  'sales_handoffs',
  'sales_link_events',
  'shipment_items',
  'shipments',
  'stock_movements',
  'stock_reservations',
  'supplier_availability_checks',
  'supplier_availability_observations',
  'supplier_confirmations',
  'supplier_failures',
  'supplier_offer_costs',
  'supplier_offers',
  'supplier_purchase_order_items',
  'supplier_purchase_orders',
  'supplier_receipts',
  'tracking_events',
  'transfer_claims',
  'underpayment_notices',
  'variant_prices',
  'wallet_credit_verifications',
]);

export type WipeReport = {
  database: string;
  counts: Record<string, number>;
  wiped: boolean;
};

export function assertDevDatabase(name: string): void {
  if (name !== 'store_dev') {
    throw new Error(`refused: only store_dev is wiped, not ${name}`);
  }
}

async function reached(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    `WITH RECURSIVE r(oid) AS (
       SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'app' AND c.relname = ANY($1)
       UNION
       SELECT con.conrelid FROM pg_constraint con JOIN r ON con.confrelid = r.oid
        WHERE con.contype = 'f')
     SELECT c.relname AS name FROM r JOIN pg_class c ON c.oid = r.oid ORDER BY 1`,
    [ROOTS],
  );
  return rows.map((r) => r.name);
}

async function counts(
  client: pg.Client,
  tables: string[],
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of tables) {
    const { rows } = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.${pg.escapeIdentifier(table)}`,
    );
    out[table] = Number(rows[0]?.n ?? 0);
  }
  return out;
}

export async function wipeCatalog(
  client: pg.Client,
  apply: boolean,
): Promise<WipeReport> {
  const db = await client.query<{ name: string }>(
    'SELECT current_database() AS name',
  );
  const database = db.rows[0]?.name ?? '';
  assertDevDatabase(database);
  const tables = await reached(client);
  const unknown = tables.filter((t) => !WIPED.has(t));
  if (unknown.length > 0) {
    throw new Error(
      `refused: these tables would also be emptied and are not reviewed: ${unknown.join(', ')}`,
    );
  }
  await client.query('BEGIN');
  try {
    const before = await counts(client, tables);
    if (!apply) {
      await client.query('ROLLBACK');
      return { database, counts: before, wiped: false };
    }
    await client.query(`SELECT set_config('app.actor_id', $1, true)`, [SYSTEM]);
    await client.query(
      `TRUNCATE ${ROOTS.map((r) => `app.${r}`).join(', ')} CASCADE`,
    );
    await client.query(
      `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
       VALUES ('USER', $1, 'catalog', $1, 'dev.wipe', 'SUCCEEDED', gen_random_uuid(), $2::jsonb)`,
      [SYSTEM, JSON.stringify({ rows: before })],
    );
    await client.query('COMMIT');
    return { database, counts: before, wiped: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main(): Promise<void> {
  assertDevelopment(process.env);
  const apply = process.argv.includes('--yes');
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  await client.connect();
  try {
    const report = await wipeCatalog(client, apply);
    for (const [table, n] of Object.entries(report.counts)) {
      if (n > 0) {
        console.log(`${table}: ${String(n)}`);
      }
    }
    console.log(
      report.wiped
        ? `${report.database}: emptied. Staff, customers, categories, warehouses, suppliers, settings and the audit log are kept.`
        : `${report.database}: dry run, nothing changed. Add --yes to empty these tables.`,
    );
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'failed');
    process.exitCode = 1;
  });
}
