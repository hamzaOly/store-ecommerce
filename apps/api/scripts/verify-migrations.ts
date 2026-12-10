import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const MIGRATIONS = 'prisma/migrations';
const LOCK = 'prisma/migration-checksums.txt';
const SECRET = '/run/secrets/pg_migrator_password';
const UNDEFINED_TABLE = '42P01';
const LINE = /^(\S+) ([0-9a-f]{64})$/;

type Applied = { name: string; checksum: string; finished: boolean };

const errors: string[] = [];

function fileChecksums(): Map<string, string> {
  const result = new Map<string, string>();
  const names = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    const sql = join(MIGRATIONS, name, 'migration.sql');
    if (!existsSync(sql)) {
      errors.push(`${name}: migration.sql missing`);
      continue;
    }
    result.set(
      name,
      createHash('sha256').update(readFileSync(sql)).digest('hex'),
    );
  }
  return result;
}

function lockChecksums(): Map<string, string> {
  const result = new Map<string, string>();
  const lines = readFileSync(LOCK, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
  let previous = '';
  for (const line of lines) {
    const match = LINE.exec(line);
    if (match === null) {
      errors.push(`lock: malformed line "${line}"`);
      continue;
    }
    const [, name, checksum] = match;
    if (result.has(name)) {
      errors.push(`lock: duplicate ${name}`);
    }
    if (name <= previous) {
      errors.push(`lock: ${name} out of order`);
    }
    previous = name;
    result.set(name, checksum);
  }
  return result;
}

async function appliedMigrations(): Promise<Applied[]> {
  const password = readFileSync(SECRET, 'utf8').trim();
  if (password.length < 32) {
    throw new Error('pg_migrator_password secret missing or too short');
  }
  const client = new pg.Client({
    host: process.env.PGHOST ?? 'postgres',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'store_dev',
    user: 'store_migrator',
    password,
  });
  await client.connect();
  try {
    const { rows } = await client.query<Applied>(
      `SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished
         FROM app._prisma_migrations
        WHERE rolled_back_at IS NULL
        ORDER BY started_at`,
    );
    return rows;
  } catch (error) {
    if ((error as { code?: string }).code === UNDEFINED_TABLE) {
      return [];
    }
    throw error;
  } finally {
    await client.end();
  }
}

const files = fileChecksums();
const lock = lockChecksums();

for (const [name, checksum] of files) {
  const locked = lock.get(name);
  if (locked === undefined) {
    errors.push(`${name}: not in lock`);
  } else if (locked !== checksum) {
    errors.push(`${name}: file differs from lock`);
  }
}
for (const name of lock.keys()) {
  if (!files.has(name)) {
    errors.push(`${name}: in lock, file missing`);
  }
}

let applied: Applied[] = [];
try {
  applied = await appliedMigrations();
} catch (error) {
  const { code, message } = error as { code?: string; message: string };
  errors.push(`database: ${code ?? message}`);
}

for (const row of applied) {
  const checksum = files.get(row.name);
  if (!row.finished) {
    errors.push(`${row.name}: failed or unfinished in database`);
  } else if (checksum === undefined) {
    errors.push(`${row.name}: applied, file missing`);
  } else if (checksum !== row.checksum) {
    errors.push(`${row.name}: file differs from database`);
  }
}

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`FAIL: ${error}`);
  }
  process.exitCode = 1;
} else {
  console.log(`OK: ${files.size} migrations, ${applied.length} applied`);
}
