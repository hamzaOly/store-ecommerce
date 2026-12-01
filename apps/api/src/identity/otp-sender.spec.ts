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
