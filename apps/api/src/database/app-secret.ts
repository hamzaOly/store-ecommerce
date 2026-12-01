import { readFileSync } from 'node:fs';

export const MIN_SECRET_LENGTH = 32;
export const DEFAULT_APP_PASSWORD_FILE = '/run/secrets/pg_app_password';

export class DatabaseSecretError extends Error {}

export function readAppPassword(
  path = process.env.PG_APP_PASSWORD_FILE ?? DEFAULT_APP_PASSWORD_FILE,
): string {
  let value: string;
  try {
    value = readFileSync(path, 'utf8').trim();
  } catch {
    throw new DatabaseSecretError(
      'database secret file is missing or unreadable',
    );
  }
  if (value.length < MIN_SECRET_LENGTH) {
    throw new DatabaseSecretError(
      `database secret is shorter than ${MIN_SECRET_LENGTH} characters`,
    );
  }
  return value;
}
