import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SecurityEventService } from '../audit/security-event.service.js';
import type { AuthzService } from './authz.service.js';
import { PermissionGuard } from './permission.guard.js';
import { stepUpSkipEnabled, warnStepUpSkip } from './step-up-skip.js';

const quiet = () => {
  const warnings: string[] = [];
  return { warnings, logger: { warn: (m: string) => warnings.push(m) } };
};

describe('stepUpSkipEnabled', () => {
  it('is on with DEV_SKIP_STEP_UP=1 outside production', () => {
    for (const NODE_ENV of [undefined, 'development', 'test']) {
      expect(stepUpSkipEnabled({ DEV_SKIP_STEP_UP: '1', NODE_ENV })).toBe(true);
    }
  });

  it('is off when unset or empty', () => {
    for (const env of [{}, { DEV_SKIP_STEP_UP: '' }]) {
      expect(stepUpSkipEnabled(env)).toBe(false);
      expect(stepUpSkipEnabled({ ...env, NODE_ENV: 'production' })).toBe(false);
    }
  });

  it('refuses to start in production', () => {
    expect(() =>
      stepUpSkipEnabled({ DEV_SKIP_STEP_UP: '1', NODE_ENV: 'production' }),
    ).toThrow(
      'DEV_SKIP_STEP_UP is set while NODE_ENV=production; remove DEV_SKIP_STEP_UP',
    );
  });

  it('refuses any value but 1', () => {
    expect(() =>
      stepUpSkipEnabled({ DEV_SKIP_STEP_UP: 'yes', NODE_ENV: 'development' }),
    ).toThrow('DEV_SKIP_STEP_UP must be 1');
  });
});

describe('warnStepUpSkip', () => {
  it('warns once when on', () => {
    const log = quiet();
    warnStepUpSkip(
      { DEV_SKIP_STEP_UP: '1', NODE_ENV: 'development' },
      log.logger,
    );
    expect(log.warnings).toHaveLength(1);
    expect(log.warnings[0]).toContain('DEV_SKIP_STEP_UP');
  });

  it('is silent when off', () => {
    const log = quiet();
    warnStepUpSkip({ NODE_ENV: 'development' }, log.logger);
    expect(log.warnings).toHaveLength(0);
  });
});

describe('PermissionGuard step-up', () => {
  const saved = {
    skip: process.env.DEV_SKIP_STEP_UP,
    env: process.env.NODE_ENV,
  };

  afterEach(() => {
    for (const [key, value] of [
      ['DEV_SKIP_STEP_UP', saved.skip],
      ['NODE_ENV', saved.env],
    ] as const) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  function build() {
    const recorded: unknown[] = [];
    const reflector = {
      getAllAndOverride: () => ({ mode: 'all', permissions: ['prices:edit'] }),
    } as unknown as Reflector;
    const authz = {
      permissionsFor: () => Promise.resolve(new Set(['prices:edit'])),
    } as unknown as AuthzService;
    const events = {
      record: (e: unknown) => {
        recorded.push(e);
        return Promise.resolve();
      },
    } as unknown as SecurityEventService;
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          principal: { audience: 'STAFF', userId: 'u', mfaFresh: false },
          socket: { remoteAddress: '127.0.0.1' },
        }),
      }),
    } as unknown as ExecutionContext;
    return {
      guard: new PermissionGuard(reflector, authz, events),
      context,
      recorded,
    };
  }

  it('asks for the code without the variable', async () => {
    delete process.env.DEV_SKIP_STEP_UP;
    const { guard, context, recorded } = build();
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { error: 'step_up_required' },
    });
    expect(recorded).toHaveLength(1);
  });

  it('lets the action through with the variable', async () => {
    process.env.DEV_SKIP_STEP_UP = '1';
    process.env.NODE_ENV = 'development';
    const { guard, context } = build();
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('fails to build in production with the variable', () => {
    process.env.DEV_SKIP_STEP_UP = '1';
    process.env.NODE_ENV = 'production';
    expect(() => build()).toThrow('DEV_SKIP_STEP_UP');
  });
});
