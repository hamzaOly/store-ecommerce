import {
  DEV_ROLES,
  asEnv,
  assertDevelopment,
  enroll,
  selectOptions,
  selectRoles,
  type Steps,
} from '../scripts/dev-staff.ts';

describe('dev staff script', () => {
  it('refuses production', () => {
    expect(() => assertDevelopment({ NODE_ENV: 'production' })).toThrow(
      /refused/,
    );
  });

  it('allows development and unset environments', () => {
    expect(() => assertDevelopment({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertDevelopment({})).not.toThrow();
  });

  it('covers the owner, Finance and Sales families', () => {
    expect(DEV_ROLES.map((r) => r.family)).toEqual([
      'STORE_OWNER',
      'FINANCE',
      'SALES',
    ]);
    for (const role of DEV_ROLES) {
      expect(role.login).toMatch(/^[a-z][a-z0-9._-]{2,31}$/);
    }
  });

  it('takes every role, or one with --only', () => {
    expect(selectRoles([])).toEqual(DEV_ROLES);
    expect(selectRoles(['--only', 'finance']).map((r) => r.login)).toEqual([
      'dev.finance',
    ]);
    expect(selectRoles(['--only=owner']).map((r) => r.login)).toEqual([
      'dev.owner',
    ]);
    expect(() => selectRoles(['--only', 'admin'])).toThrow(/owner, finance/);
    expect(() => selectRoles(['--only'])).toThrow(/owner, finance/);
  });
});

describe('dev staff options', () => {
  it('keeps credentials and prints text by default', () => {
    expect(selectOptions(['--only', 'owner'])).toEqual({
      rotate: false,
      format: 'text',
    });
    expect(selectOptions(['--rotate', '--format=env'])).toEqual({
      rotate: true,
      format: 'env',
    });
  });

  it('writes one key per line for the saved file', () => {
    const text = asEnv({
      role: DEV_ROLES[0],
      password: 'Dev-p',
      secret: 'JBSWY3DPEHPK3PXP',
      uri: 'otpauth://x',
      recoveryCodes: ['a', 'b'],
    });
    expect(text.split('\n')).toEqual([
      'login=dev.owner',
      'password=Dev-p',
      'totp_secret=JBSWY3DPEHPK3PXP',
      'totp_uri=otpauth://x',
      'recovery_codes=a,b',
      '',
    ]);
  });
});

describe('dev staff enrollment order', () => {
  function fake(
    fail: { start?: string; complete?: string } = {},
    activeLogins: string[] = [],
  ) {
    const log: string[] = [];
    const steps: Steps = {
      active: (login) => Promise.resolve(activeLogins.includes(login)),
      issue: (login) => {
        log.push(`issue ${login}`);
        return Promise.resolve({ userId: `u-${login}`, token: `t-${login}` });
      },
      grant: (userId) => {
        log.push(`grant ${userId}`);
        return Promise.resolve();
      },
      start: (token) => {
        if (token === fail.start) {
          return Promise.reject(new Error('429'));
        }
        log.push(`start ${token}`);
        return Promise.resolve({ secret: 'JBSWY3DPEHPK3PXP', uri: 'uri' });
      },
      revoke: (userId) => {
        log.push(`revoke ${userId}`);
        return Promise.resolve();
      },
      complete: (token) => {
        if (token === fail.complete) {
          return Promise.reject(new Error('429'));
        }
        log.push(`complete ${token}`);
        return Promise.resolve({ recoveryCodes: ['r1'] });
      },
    };
    return { log, steps };
  }

  it('starts every enrollment before it revokes any credential', async () => {
    const { log, steps } = fake();
    const done: string[] = [];
    await enroll(DEV_ROLES, steps, (d) => done.push(d.role.login));
    const firstRevoke = log.findIndex((l) => l.startsWith('revoke'));
    const lastStart = log.map((l) => l.startsWith('start')).lastIndexOf(true);
    expect(lastStart).toBeLessThan(firstRevoke);
    expect(done).toEqual(['dev.owner', 'dev.finance', 'dev.sales']);
  });

  it('revokes nothing when a start fails', async () => {
    const { log, steps } = fake({ start: 't-dev.finance' });
    await expect(enroll(DEV_ROLES, steps, () => undefined)).rejects.toThrow(
      '429',
    );
    expect(log.some((l) => l.startsWith('revoke'))).toBe(false);
    expect(log.some((l) => l.startsWith('complete'))).toBe(false);
  });

  it('reports finished accounts and names the one to repeat', async () => {
    const { steps } = fake({ complete: 't-dev.finance' });
    const done: string[] = [];
    await expect(
      enroll(DEV_ROLES, steps, (d) => done.push(d.role.login)),
    ).rejects.toThrow(/--only finance/);
    expect(done).toEqual(['dev.owner']);
  });

  it('touches only the chosen role', async () => {
    const { log, steps } = fake();
    await enroll(selectRoles(['--only', 'sales']), steps, () => undefined);
    expect(log.every((l) => l.includes('dev.sales'))).toBe(true);
  });

  it('leaves an active account untouched unless rotate is set', async () => {
    const { log, steps } = fake({}, ['dev.owner']);
    const kept: string[] = [];
    const done: string[] = [];
    await enroll(DEV_ROLES, steps, (d) => done.push(d.role.login), {
      rotate: false,
      kept: (r) => kept.push(r.login),
    });
    expect(kept).toEqual(['dev.owner']);
    expect(done).toEqual(['dev.finance', 'dev.sales']);
    expect(log.some((l) => l.includes('dev.owner'))).toBe(false);
  });

  it('replaces an active account with rotate', async () => {
    const { log, steps } = fake({}, ['dev.owner']);
    const done: string[] = [];
    await enroll(
      selectRoles(['--only', 'owner']),
      steps,
      (d) => done.push(d.role.login),
      { rotate: true },
    );
    expect(done).toEqual(['dev.owner']);
    expect(log).toContain('revoke u-dev.owner');
  });

  it('keeps the recovery codes for the saved file', async () => {
    const { steps } = fake();
    const codes: string[][] = [];
    await enroll(selectRoles(['--only=owner']), steps, (d) =>
      codes.push(d.recoveryCodes),
    );
    expect(codes).toEqual([['r1']]);
  });
});
