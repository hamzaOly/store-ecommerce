import { Injectable } from '@nestjs/common';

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
