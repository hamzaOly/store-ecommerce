import { OtpCodes, otpCodesFromEnv, randomOtpCode } from './otp-code.js';

const quiet = () => {
  const warnings: string[] = [];
  return { warnings, logger: { warn: (m: string) => warnings.push(m) } };
};

describe('otpCodesFromEnv', () => {
  it('returns the fixed code when DEV_FIXED_OTP is set', () => {
    const log = quiet();
    const codes = otpCodesFromEnv(
      { DEV_FIXED_OTP: '123456', NODE_ENV: 'development' },
      log.logger,
    );
    expect(codes.isFixed).toBe(true);
    expect([codes.next(), codes.next(), codes.next()]).toEqual([
      '123456',
      '123456',
      '123456',
    ]);
    expect(log.warnings).toHaveLength(1);
    expect(log.warnings[0]).toContain('DEV_FIXED_OTP');
    expect(log.warnings[0]).not.toContain('123456');
  });

  it('works without NODE_ENV and in test', () => {
    for (const NODE_ENV of [undefined, 'test']) {
      expect(
        otpCodesFromEnv(
          { DEV_FIXED_OTP: '000001', NODE_ENV },
          quiet().logger,
        ).next(),
      ).toBe('000001');
    }
  });

  it('returns random codes without DEV_FIXED_OTP', () => {
    for (const env of [{}, { DEV_FIXED_OTP: '' }]) {
      const log = quiet();
      const codes = otpCodesFromEnv(env, log.logger);
      expect(codes.isFixed).toBe(false);
      const seen = new Set(Array.from({ length: 50 }, () => codes.next()));
      expect(seen.size).toBeGreaterThan(1);
      for (const code of seen) {
        expect(code).toMatch(/^[0-9]{6}$/);
      }
      expect(log.warnings).toHaveLength(0);
    }
  });

  it('refuses to start in production with DEV_FIXED_OTP', () => {
    const log = quiet();
    expect(() =>
      otpCodesFromEnv(
        { DEV_FIXED_OTP: '123456', NODE_ENV: 'production' },
        log.logger,
      ),
    ).toThrow(
      'DEV_FIXED_OTP is set while NODE_ENV=production; remove DEV_FIXED_OTP',
    );
    expect(log.warnings).toHaveLength(0);
  });

  it('allows production without DEV_FIXED_OTP', () => {
    expect(
      otpCodesFromEnv({ NODE_ENV: 'production' }, quiet().logger).isFixed,
    ).toBe(false);
  });

  it('refuses a value that is not six digits', () => {
    for (const DEV_FIXED_OTP of ['12345', '1234567', 'abcdef', ' 123456']) {
      expect(() =>
        otpCodesFromEnv(
          { DEV_FIXED_OTP, NODE_ENV: 'development' },
          quiet().logger,
        ),
      ).toThrow('DEV_FIXED_OTP must be 6 digits');
    }
  });
});

describe('OtpCodes', () => {
  it('is random by default', () => {
    expect(new OtpCodes().isFixed).toBe(false);
    expect(randomOtpCode()).toMatch(/^[0-9]{6}$/);
  });
});
