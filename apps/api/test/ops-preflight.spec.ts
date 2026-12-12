import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnvFile, preflightProblems } from '../scripts/ops-preflight.ts';

const CLEAN = {
  NODE_ENV: 'production',
  DATABASE_URL: 'x',
  CLIENT_IP_HEADER: 'x-store-client-ip',
};

describe('production preflight', () => {
  it('accepts a clean production environment', () => {
    expect(preflightProblems(CLEAN)).toEqual([]);
  });

  it('accepts DEV_ names that are empty or missing', () => {
    expect(
      preflightProblems({ ...CLEAN, DEV_FIXED_OTP: '', DEV_SKIP_STEP_UP: '' }),
    ).toEqual([]);
  });

  it('rejects every named local-only variable', () => {
    for (const name of [
      'DEV_FIXED_OTP',
      'DEV_SKIP_STEP_UP',
      'DEV_RATE_LIMIT_SCALE',
      'DEV_FINANCE_WHATSAPP_E164',
    ]) {
      expect(preflightProblems({ ...CLEAN, [name]: '1' })).toEqual([
        `${name}: must not be set`,
      ]);
    }
  });

  it('rejects a missing or empty CLIENT_IP_HEADER in production', () => {
    for (const value of ['', '  ', undefined]) {
      expect(preflightProblems({ ...CLEAN, CLIENT_IP_HEADER: value })).toEqual([
        'CLIENT_IP_HEADER: must be set',
      ]);
    }
  });

  it('rejects an unknown DEV_ variable', () => {
    expect(preflightProblems({ ...CLEAN, DEV_SOMETHING_NEW: 'x' })).toEqual([
      'DEV_SOMETHING_NEW: must not be set',
    ]);
  });

  it('rejects a wrong or missing NODE_ENV', () => {
    for (const value of ['development', 'test', '', undefined]) {
      expect(preflightProblems({ NODE_ENV: value })).toEqual([
        'NODE_ENV: must be production',
      ]);
    }
  });

  it('never repeats a value in the problems', () => {
    const problems = preflightProblems({
      ...CLEAN,
      DEV_FIXED_OTP: 'secret-value-123',
    });
    expect(problems.join('\n')).not.toContain('secret-value-123');
  });

  it('reads an env file with comments, quotes and export', () => {
    expect(
      parseEnvFile(
        [
          '# comment',
          'NODE_ENV=production',
          'export A="quoted value"',
          "B='single'",
          'C=plain # trailing',
          'D=',
          'not a line',
          'E=a=b',
          '',
        ].join('\r\n'),
      ),
    ).toEqual({
      NODE_ENV: 'production',
      A: 'quoted value',
      B: 'single',
      C: 'plain',
      D: '',
      E: 'a=b',
    });
  });
});

describe('production preflight command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function run(content: string) {
    const file = join(dir, 'env');
    writeFileSync(file, content);
    return spawnSync(
      process.execPath,
      ['scripts/ops-preflight.ts', '--file', file],
      { encoding: 'utf8' },
    );
  }

  it('exits 0 for a clean file', () => {
    const result = run(
      'NODE_ENV=production\nCLIENT_IP_HEADER=x-store-client-ip\nDEV_FIXED_OTP=\n',
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('OK');
  });

  it('exits 1 when CLIENT_IP_HEADER is missing', () => {
    const result = run('NODE_ENV=production\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('CLIENT_IP_HEADER: must be set');
  });

  it('exits 1 and hides the value for a bad file', () => {
    const result = run(
      'NODE_ENV=production\nCLIENT_IP_HEADER=x-store-client-ip\nDEV_FIXED_OTP=123456\n',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DEV_FIXED_OTP: must not be set');
    expect(result.stderr + result.stdout).not.toContain('123456');
  });

  it('exits 2 for a missing file or path', () => {
    const missing = spawnSync(
      process.execPath,
      ['scripts/ops-preflight.ts', '--file', join(dir, 'none')],
      { encoding: 'utf8' },
    );
    expect(missing.status).toBe(2);
    const noPath = spawnSync(
      process.execPath,
      ['scripts/ops-preflight.ts', '--file'],
      { encoding: 'utf8' },
    );
    expect(noPath.status).toBe(2);
  });

  it('reads the process environment without a file', () => {
    const result = spawnSync(process.execPath, ['scripts/ops-preflight.ts'], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        CLIENT_IP_HEADER: 'x-store-client-ip',
      },
    });
    expect(result.status).toBe(0);
  });
});
