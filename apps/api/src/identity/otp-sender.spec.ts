import {
  chooseOtpSender,
  DevLogOtpSender,
  FakeOtpSender,
} from './otp-sender.js';

describe('chooseOtpSender', () => {
  const fake = new FakeOtpSender();

  it('uses the in-memory sender by default', () => {
    expect(chooseOtpSender(fake, {})).toBe(fake);
    expect(chooseOtpSender(fake, { OTP_SENDER: '' })).toBe(fake);
  });

  it('refuses the in-memory sender in production', () => {
    expect(() => chooseOtpSender(fake, { NODE_ENV: 'production' })).toThrow(
      'production needs a real OTP_SENDER',
    );
    expect(() =>
      chooseOtpSender(fake, { NODE_ENV: 'production', OTP_SENDER: '' }),
    ).toThrow('production needs a real OTP_SENDER');
  });

  it('allows the log sender only in development', () => {
    expect(
      chooseOtpSender(fake, { OTP_SENDER: 'dev-log', NODE_ENV: 'development' }),
    ).toBeInstanceOf(DevLogOtpSender);
    for (const NODE_ENV of ['production', 'test', undefined]) {
      expect(() =>
        chooseOtpSender(fake, { OTP_SENDER: 'dev-log', NODE_ENV }),
      ).toThrow('needs NODE_ENV=development');
    }
    expect(() => chooseOtpSender(fake, { OTP_SENDER: 'sms' })).toThrow(
      'unknown OTP_SENDER',
    );
  });
});
