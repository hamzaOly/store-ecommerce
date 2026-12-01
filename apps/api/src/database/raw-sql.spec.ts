import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = new URL('..', import.meta.url).pathname;
const UNSAFE = /\$(queryRawUnsafe|executeRawUnsafe)\b/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'generated' ? [] : sources(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

describe('raw SQL policy', () => {
  it('finds application sources to scan', () => {
    expect(sources(SRC).length).toBeGreaterThan(0);
  });

  it('uses no unsafe raw SQL methods in src', () => {
    const offenders = sources(SRC).filter((file) =>
      UNSAFE.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
