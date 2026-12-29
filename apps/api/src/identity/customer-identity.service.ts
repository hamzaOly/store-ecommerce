import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { FieldCipher } from '../crypto/field-cipher.js';
import { NetworkFingerprint } from '../crypto/network.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { IdTokenVerifier, type SocialProvider } from './id-token.js';
import type { OtpLocale } from './otp-sender.js';
import { OtpInvalidError, OtpService, type OtpPhone } from './otp.service.js';
import { recordSecurityEvent } from './security-events.js';

export class IdentityRefusedError extends Error {
  constructor() {
    super('sign-in is not possible');
  }
}

export type SignedIn = { userId: string; created: boolean };

type Owner = { id: string; kind: string; status: string };

type Outcome<T> = { value: T } | { refused: string };

function settle<T>(outcome: Outcome<T>): T {
  if ('refused' in outcome) {
    throw new IdentityRefusedError();
  }
  return outcome.value;
}

@Injectable()
export class CustomerIdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly cipher: FieldCipher,
    private readonly networks: NetworkFingerprint,
    private readonly tokens: IdTokenVerifier,
  ) {}

  requestSignInCode(phone: string, network: string, locale: OtpLocale) {
    return this.otp.request({ purpose: 'SIGN_IN', phone, network, locale });
  }

  async signInWithPhone(input: {
    phone: string;
    code: string;
    network: string;
    locale: OtpLocale;
  }): Promise<SignedIn> {
    const network = this.networks.of(input.network);
    const result = await this.otp.verify(
      { purpose: 'SIGN_IN', ...input },
      async (tx, phone): Promise<Outcome<SignedIn>> => {
        const owner = await this.phoneOwner(tx, phone);
        if (owner === undefined) {
          const user = await tx.user.create({
            data: { kind: 'CUSTOMER', locale: input.locale },
          });
          await this.addVerifiedPhone(tx, user.id, phone);
          await this.event(
            tx,
            'auth.customer_created',
            user.id,
            network,
            'phone',
          );
          return { value: { userId: user.id, created: true } };
        }
        if (owner.kind !== 'CUSTOMER' || owner.status !== 'ACTIVE') {
          await this.event(
            tx,
            'auth.sign_in_refused',
            owner.id,
            network,
            'account_state',
            'WARNING',
          );
          return { refused: 'account_state' };
        }
        await this.event(tx, 'auth.signed_in', owner.id, network, 'phone');
        return { value: { userId: owner.id, created: false } };
      },
    );
    if (!result.ok) {
      throw new OtpInvalidError();
    }
    return settle(result.value);
  }

  async requestPhoneVerifyCode(input: {
    userId: string;
    phone: string;
    network: string;
    locale: OtpLocale;
  }): Promise<void> {
    const phone = this.otp.phone(input.phone);
    const allowed = await runAsActor(
      this.prisma.client,
      input.userId,
      async (tx) => (await this.canVerify(tx, input.userId, phone)) === null,
    );
    if (!allowed) {
      throw new IdentityRefusedError();
    }
    await this.otp.request({ purpose: 'PHONE_VERIFY', ...input });
  }

  async verifyPhone(input: {
    userId: string;
    phone: string;
    code: string;
    network: string;
  }): Promise<void> {
    const network = this.networks.of(input.network);
    const result = await this.otp.verify(
      { purpose: 'PHONE_VERIFY', ...input },
      async (tx, phone): Promise<Outcome<null>> => {
        const refusal = await this.canVerify(tx, input.userId, phone);
        if (refusal === 'same_number') {
          return { value: null };
        }
        if (refusal !== null) {
          await this.event(
            tx,
            refusal === 'phone_conflict'
              ? 'auth.phone_conflict'
              : 'auth.phone_refused',
            input.userId,
            network,
            refusal,
            'WARNING',
          );
          return { refused: refusal };
        }
        await this.addVerifiedPhone(tx, input.userId, phone);
        await this.event(
          tx,
          'auth.phone_verified',
          input.userId,
          network,
          'phone_verify',
        );
        return { value: null };
      },
    );
    if (!result.ok) {
      throw new OtpInvalidError();
    }
    settle(result.value);
  }

  async signInWithSocial(input: {
    provider: SocialProvider;
    idToken: string;
    nonce: string;
    network: string;
    locale: OtpLocale;
  }): Promise<SignedIn> {
    await this.tokens.prepare(input.provider, input.idToken);
    const identity = this.tokens.verify(
      input.provider,
      input.idToken,
      input.nonce,
    );
    const network = this.networks.of(input.network);
    const outcome = await runAsActor(
      this.prisma.client,
      null,
      async (tx): Promise<Outcome<SignedIn>> => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('identity:' || ${identity.issuer} || '|' || ${identity.subject}, 0))`;
        const found = await tx.$queryRaw<
          (Owner & { identity_status: string })[]
        >`
          SELECT u.id, u.kind::text AS kind, u.status::text AS status, e.status::text AS identity_status
            FROM app.external_identities e JOIN app.users u ON u.id = e.user_id
           WHERE e.issuer = ${identity.issuer} AND e.subject = ${identity.subject}`;
        if (found.length === 0) {
          const user = await tx.user.create({
            data: { kind: 'CUSTOMER', locale: input.locale },
          });
          await tx.externalIdentity.create({
            data: {
              userId: user.id,
              provider: identity.provider,
              issuer: identity.issuer,
              subject: identity.subject,
            },
          });
          await this.event(
            tx,
            'auth.customer_created',
            user.id,
            network,
            input.provider.toLowerCase(),
          );
          return { value: { userId: user.id, created: true } };
        }
        const owner = found[0];
        if (
          owner.identity_status !== 'ACTIVE' ||
          owner.kind !== 'CUSTOMER' ||
          owner.status !== 'ACTIVE'
        ) {
          await this.event(
            tx,
            'auth.sign_in_refused',
            owner.id,
            network,
            'account_state',
            'WARNING',
          );
          return { refused: 'account_state' };
        }
        await this.event(
          tx,
          'auth.signed_in',
          owner.id,
          network,
          input.provider.toLowerCase(),
        );
        return { value: { userId: owner.id, created: false } };
      },
    );
    return settle(outcome);
  }

  private async phoneOwner(
    tx: Prisma.TransactionClient,
    phone: OtpPhone,
  ): Promise<Owner | undefined> {
    const rows = await tx.$queryRaw<Owner[]>`
      SELECT u.id, u.kind::text AS kind, u.status::text AS status
        FROM app.user_phones p JOIN app.users u ON u.id = p.user_id
       WHERE p.phone_blind_index = ${new Uint8Array(phone.index)}
         AND p.verified_at IS NOT NULL AND p.removed_at IS NULL`;
    return rows[0];
  }

  private async canVerify(
    tx: Prisma.TransactionClient,
    userId: string,
    phone: OtpPhone,
  ): Promise<string | null> {
    const users = await tx.$queryRaw<Owner[]>`
      SELECT id, kind::text AS kind, status::text AS status FROM app.users WHERE id = ${userId}::uuid`;
    if (
      users.length === 0 ||
      users[0].kind !== 'CUSTOMER' ||
      users[0].status !== 'ACTIVE'
    ) {
      return 'account_state';
    }
    const current = await tx.$queryRaw<{ same: boolean }[]>`
      SELECT phone_blind_index = ${new Uint8Array(phone.index)} AS same
        FROM app.user_phones
       WHERE user_id = ${userId}::uuid AND verified_at IS NOT NULL AND removed_at IS NULL`;
    if (current.length > 0) {
      return current[0].same ? 'same_number' : 'phone_change';
    }
    const owner = await this.phoneOwner(tx, phone);
    return owner === undefined ? null : 'phone_conflict';
  }

  private async addVerifiedPhone(
    tx: Prisma.TransactionClient,
    userId: string,
    phone: OtpPhone,
  ): Promise<void> {
    const sealed = this.cipher.seal('user_phones.phone_ciphertext', phone.e164);
    await tx.$executeRaw`
      WITH t AS (SELECT clock_timestamp() AS at)
      INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, created_at, verified_at)
      SELECT ${userId}::uuid, ${new Uint8Array(sealed.ciphertext)}, ${sealed.keyVersion}::smallint,
             ${new Uint8Array(phone.index)}, ${phone.keyVersion}::smallint, t.at, t.at
        FROM t`;
  }

  private event(
    tx: Prisma.TransactionClient,
    type: string,
    userId: string,
    network: Buffer,
    reason: string,
    severity: 'INFO' | 'WARNING' = 'INFO',
  ): Promise<void> {
    return recordSecurityEvent(tx, {
      type,
      severity,
      correlationId: randomUUID(),
      userId,
      network,
      reason,
    });
  }
}
