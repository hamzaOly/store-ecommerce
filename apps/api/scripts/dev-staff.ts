import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { fromBase32, totpAt } from '../src/staff/totp.ts';
import { issueInvite, revokeCredential } from './staff-invite.ts';

const SYSTEM = '00000000-0000-4000-8000-000000000001';
const SECRET = '/run/secrets/pg_migrator_password';

export const DEV_ROLES = [
  {
    name: 'owner',
    login: 'dev.owner',
    code: 'dev_owner',
    family: 'STORE_OWNER',
  },
  {
    name: 'finance',
    login: 'dev.finance',
    code: 'dev_finance',
    family: 'FINANCE',
  },
  { name: 'sales', login: 'dev.sales', code: 'dev_sales', family: 'SALES' },
] as const;

export type DevRole = (typeof DEV_ROLES)[number];

export function selectRoles(args: string[]): readonly DevRole[] {
  const at = args.findIndex((a) => a === '--only' || a.startsWith('--only='));
  if (at === -1) {
    return DEV_ROLES;
  }
  const arg = args[at] ?? '';
  const value = arg.startsWith('--only=')
    ? arg.slice('--only='.length)
    : (args[at + 1] ?? '');
  const role = DEV_ROLES.find((r) => r.name === value);
  if (role === undefined) {
    throw new Error('--only takes owner, finance or sales');
  }
  return [role];
}

export type Options = { rotate: boolean; format: 'text' | 'env' };

export function selectOptions(args: string[]): Options {
  const format = args.includes('--format=env') ? 'env' : 'text';
  return { rotate: args.includes('--rotate'), format };
}

export type Steps = {
  active: (login: string) => Promise<boolean>;
  issue: (login: string) => Promise<{ userId: string; token: string }>;
  grant: (userId: string, role: DevRole) => Promise<void>;
  start: (token: string) => Promise<{ secret: string; uri: string }>;
  revoke: (userId: string) => Promise<void>;
  complete: (
    token: string,
    password: string,
    code: string,
  ) => Promise<{ recoveryCodes: string[] }>;
};

export type Enrolled = {
  role: DevRole;
  password: string;
  secret: string;
  uri: string;
  recoveryCodes: string[];
};

export async function enroll(
  roles: readonly DevRole[],
  steps: Steps,
  report: (done: Enrolled) => void,
  options: { rotate: boolean; kept?: (role: DevRole) => void } = {
    rotate: true,
  },
): Promise<void> {
  const chosen: DevRole[] = [];
  for (const role of roles) {
    if (!options.rotate && (await steps.active(role.login))) {
      options.kept?.(role);
    } else {
      chosen.push(role);
    }
  }
  const open: {
    role: DevRole;
    userId: string;
    token: string;
    secret: string;
    uri: string;
  }[] = [];
  for (const role of chosen) {
    const invite = await steps.issue(role.login);
    await steps.grant(invite.userId, role);
    const started = await steps.start(invite.token);
    open.push({ role, ...invite, ...started });
  }
  for (const item of open) {
    const password = `Dev-${randomBytes(12).toString('base64url')}`;
    const code = totpAt(
      fromBase32(item.secret),
      Math.floor(Date.now() / 30_000),
    );
    await steps.revoke(item.userId);
    let recoveryCodes: string[];
    try {
      ({ recoveryCodes } = await steps.complete(item.token, password, code));
    } catch (error) {
      throw new Error(
        `${item.role.login} lost its old credential and was not enrolled; run again with --only ${item.role.name} (${error instanceof Error ? error.message : 'failed'})`,
      );
    }
    report({
      role: item.role,
      password,
      secret: item.secret,
      uri: item.uri,
      recoveryCodes,
    });
  }
}

export function asEnv(done: Enrolled): string {
  return [
    `login=${done.role.login}`,
    `password=${done.password}`,
    `totp_secret=${done.secret}`,
    `totp_uri=${done.uri}`,
    `recovery_codes=${done.recoveryCodes.join(',')}`,
    '',
  ].join('\n');
}

export function asText(done: Enrolled): string {
  return [
    done.role.family,
    `  login:    ${done.role.login}`,
    `  password: ${done.password}`,
    `  totp:     ${done.secret}`,
    `  uri:      ${done.uri}`,
    `  recovery: ${done.recoveryCodes.join(' ')}`,
    '',
  ].join('\n');
}

async function active(client: pg.Client, login: string): Promise<boolean> {
  const found = await client.query(
    `SELECT 1 FROM app.staff_credentials c
       JOIN app.staff_accounts a ON a.user_id = c.user_id
      WHERE a.login_name = $1 AND c.revoked_at IS NULL`,
    [login],
  );
  return (found.rowCount ?? 0) > 0;
}

export function assertDevelopment(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('refused: dev-staff never runs with NODE_ENV=production');
  }
}

async function grant(
  client: pg.Client,
  userId: string,
  code: string,
  family: string,
): Promise<void> {
  await client.query(`SELECT set_config('app.actor_id', $1, false)`, [SYSTEM]);
  const found = await client.query<{ id: string }>(
    'SELECT id FROM app.roles WHERE code = $1',
    [code],
  );
  let roleId = found.rows[0]?.id;
  if (roleId === undefined) {
    const made = await client.query<{ id: string }>(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [code, family],
    );
    roleId = made.rows[0]?.id ?? '';
  }
  await client.query(
    `INSERT INTO app.user_roles (user_id, role_id, granted_by)
     SELECT $1, $2, $3
      WHERE NOT EXISTS (
        SELECT 1 FROM app.user_roles WHERE user_id = $1 AND role_id = $2 AND revoked_at IS NULL)`,
    [userId, roleId, SYSTEM],
  );
}

async function post<T>(base: string, path: string, body: unknown): Promise<T> {
  const origin = process.env.DEV_STAFF_ORIGIN ?? 'http://localhost:5174';
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`${path} answered ${res.status}`);
  }
  return (await res.json()) as T;
}

async function main(): Promise<void> {
  assertDevelopment(process.env);
  const base = process.env.DEV_STAFF_API ?? 'http://app:3000';
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password: readFileSync(SECRET, 'utf8').trim(),
  });
  const args = process.argv.slice(2);
  const options = selectOptions(args);
  await client.connect();
  try {
    await enroll(
      selectRoles(args),
      {
        active: (login) => active(client, login),
        issue: (login) => issueInvite(client, login, { keepCredential: true }),
        grant: (userId, role) => grant(client, userId, role.code, role.family),
        start: (token) =>
          post<{ secret: string; uri: string }>(base, '/staff/invites/start', {
            token,
          }),
        revoke: (userId) => revokeCredential(client, userId),
        complete: (token, password, code) =>
          post<{ recoveryCodes: string[] }>(base, '/staff/invites/complete', {
            token,
            password,
            code,
          }),
      },
      (done) => {
        process.stdout.write(
          options.format === 'env' ? asEnv(done) : asText(done),
        );
      },
      {
        rotate: options.rotate,
        kept: (role) => {
          console.error(
            `${role.login}: already active, nothing changed (--rotate replaces it)`,
          );
        },
      },
    );
    console.error('Synthetic accounts for local development only.');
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
