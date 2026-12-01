import { BadRequestException } from '@nestjs/common';
import type { OtpLocale } from '../identity/otp-sender.js';

export type Body = Record<string, unknown>;

export function invalid(): BadRequestException {
  return new BadRequestException({ error: 'invalid_request' });
}

export function fields(body: unknown, allowed: string[]): Body {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid();
  }
  const keys = Object.keys(body);
  if (keys.some((k) => !allowed.includes(k))) {
    throw invalid();
  }
  return body as Body;
}

export function text(body: Body, key: string, max: number): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw invalid();
  }
  return value;
}

export function locale(body: Body): OtpLocale {
  const value = body.locale;
  if (value !== 'ar' && value !== 'en') {
    throw invalid();
  }
  return value;
}
