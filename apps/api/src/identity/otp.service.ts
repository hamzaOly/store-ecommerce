import { randomInt, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { NetworkFingerprint } from '../crypto/network.js';
import { OtpHasher, type OtpPurpose } from '../crypto/otp-hash.js';
import { normalizePhone, PhoneIndex } from '../crypto/phone.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { OTP_POLICY } from './otp-policy.js';
import { OtpSender, otpText, type OtpLocale } from './otp-sender.js';
import { recordSecurityEvent } from './security-events.js';

export class OtpLimitedError extends Error {
  constructor() {
    super('too many codes, try again later');
  }
}

export class OtpInvalidError extends Error {
  constructor() {
    super('the code is not valid');
  }
}

export type OtpPhone = { e164: string; index: Buffer; keyVersion: number };

export type OtpRequest = {
  purpose: OtpPurpose;
  phone: string;
  network: string;
  locale: OtpLocale;
  userId?: string | null;
};

export type OtpCheck = {
  purpose: OtpPurpose;
  phone: string;
  code: string;
  network: string;
  userId?: string | null;
};

export type Verified<T> = { ok: true; value: T } | { ok: false };

const CODE = /^[0-9]{6}$/;

type Limits = {
  hour: number;
  day: number;
  recent: boolean;
  failed: number;
  paused: boolean;
};

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly phones: PhoneIndex,
    private readonly hasher: OtpHasher,
    private readonly networks: NetworkFingerprint,
    private readonly sender: OtpSender,
  ) {}

  phone(input: string): OtpPhone {
    const e164 = normalizePhone(input);
    const { index, keyVersion } = this.phones.index(e164);
    return { e164, index, keyVersion };
  }

  async lockPhone(tx: Prisma.TransactionClient, index: Buffer): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('otp:phone:' || encode(${new Uint8Array(index)}::bytea, 'hex'), 0))`;
  }

  async request(input: OtpRequest): Promise<void> {
    const phone = this.phone(input.phone);
    const network = this.networks.of(input.network);
    const correlationId = randomUUID();
    const code = randomInt(0, 10 ** OTP_POLICY.digits)
      .toString()
      .padStart(OTP_POLICY.digits, '0');
    const userId = input.userId ?? null;
    const sent = await runAsActor(this.prisma.client, userId, async (tx) => {
      await this.lockPhone(tx, phone.index);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('otp:network:' || encode(${new Uint8Array(network)}::bytea, 'hex'), 0))`;
      const limits = await this.limits(tx, phone.index);
      const networkRows = await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM app.security_events
         WHERE event_type = 'auth.otp_sent' AND network_fingerprint = ${new Uint8Array(network)}
           AND occurred_at > clock_timestamp() - make_interval(hours => 1)`;
      const reason = limits.recent
        ? 'spacing'
        : limits.paused
          ? 'paused'
          : limits.hour >= OTP_POLICY.perNumberHour
            ? 'number_hour'
            : limits.day >= OTP_POLICY.perNumberDay
              ? 'number_day'
              : networkRows[0].count >= OTP_POLICY.perNetworkHour
                ? 'network_hour'
                : null;
      if (reason !== null) {
        await recordSecurityEvent(tx, {
          type: 'auth.otp_limited',
          severity: 'WARNING',
          correlationId,
          userId,
          network,
          reason,
        });
        return false;
      }
      await tx.$executeRaw`
        UPDATE app.otp_challenges SET consumed_at = clock_timestamp()
         WHERE phone_blind_index = ${new Uint8Array(phone.index)}
           AND purpose = ${input.purpose}::app.otp_purpose
           AND consumed_at IS NULL
           AND attempt_count < ${OTP_POLICY.maxAttempts}
           AND expires_at > clock_timestamp()`;
      const hash = this.hasher.hash(input.purpose, phone.index, code);
      await tx.$executeRaw`
        WITH t AS (SELECT clock_timestamp() AS at)
        INSERT INTO app.otp_challenges (purpose, user_id, phone_blind_index, blind_index_key_version, code_hash, created_at, expires_at)
        SELECT ${input.purpose}::app.otp_purpose, ${userId}::uuid, ${new Uint8Array(phone.index)}, ${phone.keyVersion}::smallint,
               ${new Uint8Array(hash)}, t.at, t.at + make_interval(mins => ${OTP_POLICY.validMinutes})
          FROM t`;
      await recordSecurityEvent(tx, {
        type: 'auth.otp_sent',
        severity: 'INFO',
        correlationId,
        userId,
        network,
        reason: input.purpose.toLowerCase(),
      });
      return true;
    });
    if (!sent) {
      throw new OtpLimitedError();
    }
    await this.sender.send({
      to: phone.e164,
      text: otpText(code, input.locale),
    });
  }

  private async limits(
    tx: Prisma.TransactionClient,
    index: Buffer,
  ): Promise<Limits> {
    const rows = await tx.$queryRaw<Limits[]>`
      SELECT
        count(*) FILTER (WHERE created_at > clock_timestamp() - make_interval(hours => 1))::int AS hour,
        count(*)::int AS day,
        coalesce(bool_or(created_at > clock_timestamp() - make_interval(secs => ${OTP_POLICY.spacingSeconds})), false) AS recent,
        count(*) FILTER (WHERE attempt_count >= ${OTP_POLICY.maxAttempts} AND consumed_at IS NULL
                           AND created_at > clock_timestamp() - make_interval(hours => 1))::int AS failed,
        coalesce(
          count(*) FILTER (WHERE attempt_count >= ${OTP_POLICY.maxAttempts} AND consumed_at IS NULL
                             AND created_at > clock_timestamp() - make_interval(hours => 1)) >= ${OTP_POLICY.failedCodesForPause}
          AND clock_timestamp() < max(expires_at) FILTER (WHERE attempt_count >= ${OTP_POLICY.maxAttempts} AND consumed_at IS NULL)
                                    + make_interval(mins => ${OTP_POLICY.pauseMinutes}),
          false) AS paused
        FROM app.otp_challenges
       WHERE phone_blind_index = ${new Uint8Array(index)}
         AND created_at > clock_timestamp() - make_interval(days => 1)`;
    return rows[0];
  }

  async verify<T>(
    input: OtpCheck,
    onMatch: (tx: Prisma.TransactionClient, phone: OtpPhone) => Promise<T>,
  ): Promise<Verified<T>> {
    const phone = this.phone(input.phone);
    if (!CODE.test(input.code)) {
      return { ok: false };
    }
    const network = this.networks.of(input.network);
    const correlationId = randomUUID();
    const userId = input.userId ?? null;
    return runAsActor(this.prisma.client, userId, async (tx) => {
      await this.lockPhone(tx, phone.index);
      const open = await tx.$queryRaw<{ id: string; code_hash: Buffer }[]>`
        SELECT id, code_hash FROM app.otp_challenges
         WHERE phone_blind_index = ${new Uint8Array(phone.index)}
           AND purpose = ${input.purpose}::app.otp_purpose
           AND user_id IS NOT DISTINCT FROM ${userId}::uuid
           AND consumed_at IS NULL
           AND attempt_count < ${OTP_POLICY.maxAttempts}
           AND expires_at > clock_timestamp()
         ORDER BY created_at DESC, id DESC
         LIMIT 1`;
      if (open.length === 0) {
        await recordSecurityEvent(tx, {
          type: 'auth.otp_failed',
          severity: 'INFO',
          correlationId,
          userId,
          network,
          reason: 'no_open_code',
        });
        return { ok: false } as const;
      }
      const challenge = open[0];
      const counted = await tx.$queryRaw<{ attempt_count: number }[]>`
        UPDATE app.otp_challenges SET attempt_count = attempt_count + 1
         WHERE id = ${challenge.id}::uuid
         RETURNING attempt_count`;
      const matches = this.hasher.matches(
        input.purpose,
        phone.index,
        input.code,
        Buffer.from(challenge.code_hash),
      );
      if (!matches) {
        const exhausted = counted[0].attempt_count >= OTP_POLICY.maxAttempts;
        await recordSecurityEvent(tx, {
          type: exhausted ? 'auth.otp_exhausted' : 'auth.otp_failed',
          severity: exhausted ? 'WARNING' : 'INFO',
          correlationId,
          userId,
          network,
          reason: 'wrong_code',
        });
        return { ok: false } as const;
      }
      await tx.$executeRaw`UPDATE app.otp_challenges SET consumed_at = clock_timestamp() WHERE id = ${challenge.id}::uuid`;
      return { ok: true, value: await onMatch(tx, phone) } as const;
    });
  }
}
