import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

const SECRET = '/run/secrets/pg_migrator_password';
const HOST = `${process.env.PGHOST ?? 'postgres'}:${process.env.PGPORT ?? '5432'}`;
const DATABASE = process.env.PGDATABASE ?? 'store_dev';

function migratorUrl(database: string): string {
  const password = readFileSync(SECRET, 'utf8').trim();
  if (password.length < 32) {
    throw new Error('pg_migrator_password secret missing or too short');
  }
  return `postgresql://store_migrator:${encodeURIComponent(password)}@${HOST}/${database}?schema=app`;
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Optional without secret
  ...(existsSync(SECRET) && {
    datasource: {
      url: migratorUrl(DATABASE),
      shadowDatabaseUrl: migratorUrl('store_shadow'),
    },
  }),
});
