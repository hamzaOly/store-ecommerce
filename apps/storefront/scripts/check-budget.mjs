import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const LIMIT = 200 * 1024;
const dir = 'dist/assets';
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const total = files.reduce(
  (sum, f) => sum + gzipSync(readFileSync(join(dir, f))).length,
  0,
);
console.log(
  `first-page JS: ${(total / 1024).toFixed(1)} KiB gzip (limit ${LIMIT / 1024} KiB)`,
);
if (files.length === 0 || total > LIMIT) {
  process.exitCode = 1;
}
