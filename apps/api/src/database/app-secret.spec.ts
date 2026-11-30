import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSecretError, readAppPassword } from './app-secret.js';

describe('readAppPassword', () => {
  const dir = mkdtempSync(join(tmpdir(), 'secret-'));

  it('returns a trimmed secret of at least 32 characters', () => {
    const file = join(dir, 'ok.txt');
    writeFileSync(file, `${'a'.repeat(32)}\n`);
    expect(readAppPassword(file)).toBe('a'.repeat(32));
  });

  it('rejects a missing file without naming the secret value', () => {
    expect(() => readAppPassword(join(dir, 'missing.txt'))).toThrow(
      new DatabaseSecretError('database secret file is missing or unreadable'),
    );
  });

  it('rejects a short secret', () => {
    const file = join(dir, 'short.txt');
    writeFileSync(file, 'b'.repeat(31));
    expect(() => readAppPassword(file)).toThrow(
      'database secret is shorter than 32 characters',
    );
  });
});
