import { Injectable, Logger } from '@nestjs/common';

export type OtpLocale = 'ar' | 'en';

export type OtpMessage = { to: string; text: string };

export const STORE_NAME = 'Store';

export function otpText(code: string, locale: OtpLocale): string {
  return locale === 'ar'
    ? `${STORE_NAME}: رمز التحقق ${code}`
    : `${STORE_NAME}: your code is ${code}`;
}

export abstract class OtpSender {
  abstract send(message: OtpMessage): Promise<void>;
}

@Injectable()
export class FakeOtpSender extends OtpSender {
  private readonly sent: OtpMessage[] = [];

  send(message: OtpMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  lastTo(to: string): OtpMessage | undefined {
    return this.sent.filter((m) => m.to === to).at(-1);
  }

  count(): number {
    return this.sent.length;
  }
}

export class DevLogOtpSender extends OtpSender {
  private readonly logger = new Logger('DevLogOtpSender');

  send(message: OtpMessage): Promise<void> {
    this.logger.warn(`dev OTP to ...${message.to.slice(-4)}: ${message.text}`);
    return Promise.resolve();
  }
}

export function chooseOtpSender(
  fake: FakeOtpSender,
  env: NodeJS.ProcessEnv = process.env,
): OtpSender {
  if (env.OTP_SENDER === undefined || env.OTP_SENDER === '') {
    if (env.NODE_ENV === 'production') {
      throw new Error('production needs a real OTP_SENDER');
    }
    return fake;
  }
  if (env.OTP_SENDER !== 'dev-log') {
    throw new Error('unknown OTP_SENDER');
  }
  if (env.NODE_ENV !== 'development') {
    throw new Error('OTP_SENDER=dev-log needs NODE_ENV=development');
  }
  return new DevLogOtpSender();
}
