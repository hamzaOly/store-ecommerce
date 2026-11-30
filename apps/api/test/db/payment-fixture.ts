import { randomBytes } from 'node:crypto';
import pg from 'pg';

export type Payment = {
  granter: string;
  finance: string;
  role: string;
  wallet: string;
};

async function id(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0].id;
}

export async function verifyPayment(
  client: pg.Client,
  order: string,
  amountFils: number,
): Promise<Payment> {
  const staff = `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`;
  const granter = await id(client, staff);
  const finance = await id(client, staff);
  const t = randomBytes(4).toString('hex');
  const role = await id(
    client,
    `INSERT INTO app.roles (code, family) VALUES ($1, 'FINANCE') RETURNING id`,
    [`fin_${t}`],
  );
  await client.query(
    'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
    [finance, role, granter],
  );
  const code = `w-${t}`;
  const wallet = await id(
    client,
    `INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by) VALUES ($1, 1, 'ar', 'en', true, $2, 1, now(), $3) RETURNING id`,
    [code, randomBytes(60), granter],
  );
  await client.query(`SELECT set_config('app.actor_id', $1, true)`, [finance]);
  await client.query(
    `INSERT INTO app.wallet_credit_verifications (order_id, wallet_method_id, wallet_code, transaction_reference, amount_fils, credited_at, evidence_object_key, evidence_sha256, evidence_media_type, evidence_size_bytes, verified_by) VALUES ($1, $2, $3, $4, $5, now() - interval '1 second', 'evidence/test', $6, 'image/png', 1, $7)`,
    [order, wallet, code, `TX-${t}`, amountFils, randomBytes(32), finance],
  );
  return { granter, finance, role, wallet };
}

export async function removePayments(
  client: pg.Client,
  payments: Payment[],
): Promise<void> {
  const wallets = payments.map((p) => p.wallet);
  const roles = payments.map((p) => p.role);
  const users = payments.flatMap((p) => [p.finance, p.granter]);
  await client.query('DELETE FROM app.wallet_methods WHERE id = ANY($1)', [
    wallets,
  ]);
  await client.query('DELETE FROM app.user_roles WHERE role_id = ANY($1)', [
    roles,
  ]);
  await client.query('DELETE FROM app.roles WHERE id = ANY($1)', [roles]);
  await client.query('DELETE FROM app.users WHERE id = ANY($1)', [users]);
}
