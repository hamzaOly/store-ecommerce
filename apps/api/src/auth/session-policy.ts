export type Audience = 'CUSTOMER' | 'STAFF';

export type Strength =
  'SOCIAL' | 'PHONE_OTP' | 'SOCIAL_AND_PHONE_OTP' | 'PASSWORD_AND_TOTP';

export const SESSION_POLICY: Record<
  Audience,
  {
    absoluteSeconds: number;
    idleSeconds: number;
    cookie: string;
    sameSite: 'lax' | 'strict';
  }
> = {
  CUSTOMER: {
    absoluteSeconds: 30 * 24 * 3600,
    idleSeconds: 7 * 24 * 3600,
    cookie: '__Host-store_session',
    sameSite: 'lax',
  },
  STAFF: {
    absoluteSeconds: 8 * 3600,
    idleSeconds: 30 * 60,
    cookie: '__Host-store_staff',
    sameSite: 'strict',
  },
};

export const LAST_SEEN_WRITE_SECONDS = 5 * 60;

export const STEP_UP_SECONDS = 15 * 60;

export const NONCE_COOKIE = '__Host-store_nonce';
export const NONCE_SECONDS = 10 * 60;

export const MAX_ACTIVE_SESSIONS: Record<Audience, number> = {
  CUSTOMER: 5,
  STAFF: 2,
};
