import { randomInt } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { OTP_POLICY } from './otp-policy.js';

const CODE = new RegExp(`^[0-9]{${OTP_POLICY.digits}}$`);

export function randomOtpCode(): string {
  return randomInt(0, 10 ** OTP_POLICY.digits)
    .toString()
    .padStart(OTP_POLICY.digits, '0');
}

export class OtpCodes {
  constructor(private readonly fixed: string | null = null) {}

  get isFixed(): boolean {
    return this.fixed !== null;
  }

  next(): string {
    return this.fixed ?? randomOtpCode();
  }
}

export function otpCodesFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  logger: Pick<Logger, 'warn'> = new Logger('OtpCodes'),
): OtpCodes {
  const value = env.DEV_FIXED_OTP;
  if (value === undefined || value === '') {
    return new OtpCodes();
  }
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'DEV_FIXED_OTP is set while NODE_ENV=production; remove DEV_FIXED_OTP',
    );
  }
  if (!CODE.test(value)) {
    throw new Error(`DEV_FIXED_OTP must be ${OTP_POLICY.digits} digits`);
  }
  logger.warn(
    'DEV_FIXED_OTP is set: every OTP uses one fixed code. Local testing only.',
  );
  return new OtpCodes(value);
}
