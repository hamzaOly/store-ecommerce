import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Local development only (Stage 2 S2.1). The migration role's password comes
// from a Compose secret file, never from .env or the command line.
const SECRET = '/run/secrets/pg_migrator_password';
const HOST = 'postgres:5432';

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
  // `prisma generate` and `prisma --version` need no database, so the
  // datasource is added only when the secret is mounted.
  ...(existsSync(SECRET) && {
    datasource: {
      url: migratorUrl('store_dev'),
      shadowDatabaseUrl: migratorUrl('store_shadow'),
    },
  }),
});
