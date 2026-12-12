import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

type Env = Record<string, string | undefined>;

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

export function parseEnvFile(text: string): Env {
  const result: Env = {};
  for (const raw of text.split('\n')) {
    const match = LINE.exec(raw.replace(/\r$/, ''));
    if (match === null) {
      continue;
    }
    let value = (match[2] ?? '').trim();
    const quote = value[0];
    if (
      value.length >= 2 &&
      (quote === '"' || quote === "'") &&
      value.endsWith(quote)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    result[match[1] as string] = value;
  }
  return result;
}

export function preflightProblems(env: Env): string[] {
  const problems: string[] = [];
  if (env.NODE_ENV !== 'production') {
    problems.push('NODE_ENV: must be production');
  } else if ((env.CLIENT_IP_HEADER ?? '').trim() === '') {
    problems.push('CLIENT_IP_HEADER: must be set');
  }
  for (const [name, value] of Object.entries(env).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (name.startsWith('DEV_') && value !== undefined && value !== '') {
      problems.push(`${name}: must not be set`);
    }
  }
  return problems;
}

function main(argv: string[]): number {
  let env: Env = process.env;
  const flag = argv.indexOf('--file');
  if (flag !== -1) {
    const path = argv[flag + 1];
    if (path === undefined || path.startsWith('--')) {
      console.error('FAIL: --file needs a path');
      return 2;
    }
    try {
      env = parseEnvFile(readFileSync(path, 'utf8'));
    } catch {
      console.error('FAIL: env file could not be read');
      return 2;
    }
  }
  const problems = preflightProblems(env);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`FAIL: ${problem}`);
    }
    return 1;
  }
  console.log('OK: production environment is clean');
  return 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main(process.argv.slice(2));
}
