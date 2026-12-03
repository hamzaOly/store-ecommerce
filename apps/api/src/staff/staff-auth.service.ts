import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import type { Principal } from '../auth/session.service.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { NetworkFingerprint } from '../crypto/network.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  recordSecurityEvent,
  type Severity,
} from '../identity/security-events.js';
import {
  LOGIN_NAME,
  newRecoveryCode,
  normalizeRecoveryCode,
  passwordProblem,
  RECOVERY_CODES,
  recoveryCodeHash,
  SIGN_IN_PAUSE,
} from './credentials-policy.js';
import { PasswordGate } from './password-gate.js';
import {
  fromBase32,
  matchTotp,
  newTotpSecret,
  otpauthUri,
  toBase32,
} from './totp.js';

export class StaffClock {
  nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }
}

export class InviteError extends Error {}
export class InviteCodeError extends Error {}
export class WeakPasswordError extends Error {}
export class StaffForbiddenError extends Error {}
export class LoginNameTakenError extends Error {}
export class StaffNotFoundError extends Error {}
export class LoginNameError extends Error {}

type Account = {
  user_id: string;
  status: string;
  credential_id: string | null;
  password_hash: string | null;
  totp_ciphertext: Buffer | null;
  totp_key_version: number | null;
  totp_last_step: bigint | null;
};

type Credential = {
  credential_id: string;
  totp_ciphertext: Buffer;
  totp_key_version: number;
  totp_last_step: bigint | null;
};

const dummyHash = argon2.hash(randomBytes(16).toString('hex'), {
  type: argon2.argon2id,
});

type UsableAccount = Account & {
  credential_id: string;
  password_hash: string;
  totp_ciphertext: Buffer;
  totp_key_version: number;
};

function usable(account: Account): account is UsableAccount {
  return (
    account.status === 'ACTIVE' &&
    account.credential_id !== null &&
    account.password_hash !== null &&
    account.totp_ciphertext !== null &&
    account.totp_key_version !== null
  );
}

export function inviteHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

function databaseCode(error: unknown): string | undefined {
  const meta = (
    error as {
      meta?: { driverAdapterError?: { cause?: { originalCode?: string } } };
    }
  ).meta;
  return meta?.driverAdapterError?.cause?.originalCode;
}

function mapDatabase(error: unknown): never {
  const code = databaseCode(error);
  if (code === '42501') {
    throw new StaffForbiddenError();
  }
  if (code === '23505') {
    throw new LoginNameTakenError();
  }
  throw error;
}

@Injectable()
export class StaffAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
    private readonly networks: NetworkFingerprint,
    private readonly clock: StaffClock,
    private readonly gate: PasswordGate,
  ) {}

  async signIn(input: {
    login: string;
    password: string;
    code: string;
    network: string;
  }): Promise<string | null> {
    const name = input.login.trim().toLowerCase();
    const network = this.networks.of(input.network);
    const found = LOGIN_NAME.test(name)
      ? await runAsActor(this.prisma.client, null, (tx) =>
          this.account(tx, name),
        )
      : undefined;
    const usableHash =
      found !== undefined && usable(found) ? found.password_hash : null;
    const passwordOk = await this.gate.run(async () =>
      argon2.verify(usableHash ?? (await dummyHash), input.password),
    );
    return runAsActor(this.prisma.client, null, async (tx) => {
      if (found === undefined) {
        await this.event(
          tx,
          'staff.sign_in_failed',
          null,
          network,
          'unknown_login',
          'WARNING',
        );
        return null;
      }
      const fail = async (reason: string) => {
        await this.event(
          tx,
          'staff.sign_in_failed',
          found.user_id,
          network,
          reason,
          'WARNING',
        );
        return null;
      };
      await this.lock(tx, found.user_id);
      if (await this.paused(tx, found.user_id)) {
        await this.event(
          tx,
          'staff.sign_in_paused',
          found.user_id,
          network,
          'paused',
          'WARNING',
        );
        return null;
      }
      const account = await this.account(tx, name);
      if (
        usableHash === null ||
        account === undefined ||
        !usable(account) ||
        account.user_id !== found.user_id ||
        account.credential_id !== found.credential_id
      ) {
        return fail('no_credential');
      }
      if (!passwordOk) {
        return fail('password');
      }
      const factor = await this.secondFactor(
        tx,
        {
          credential_id: account.credential_id,
          totp_ciphertext: account.totp_ciphertext,
          totp_key_version: account.totp_key_version,
          totp_last_step: account.totp_last_step,
        },
        input.code,
        true,
      );
      if (factor === null) {
        return fail('second_factor');
      }
      await this.event(tx, 'staff.signed_in', account.user_id, network, factor);
      return account.user_id;
    });
  }

  async stepUp(
    principal: Principal,
    code: string,
    network: string,
  ): Promise<boolean> {
    const fingerprint = this.networks.of(network);
    return runAsActor(this.prisma.client, principal.userId, async (tx) => {
      await this.lock(tx, principal.userId);
      if (await this.paused(tx, principal.userId)) {
        await this.event(
          tx,
          'staff.sign_in_paused',
          principal.userId,
          fingerprint,
          'step_up',
          'WARNING',
        );
        return false;
      }
      const rows = await tx.$queryRaw<Credential[]>`
        SELECT id AS credential_id, totp_ciphertext, totp_key_version, totp_last_step
          FROM app.staff_credentials WHERE user_id = ${principal.userId}::uuid AND revoked_at IS NULL`;
      const factor =
        rows.length === 1
          ? await this.secondFactor(tx, rows[0], code, false)
          : null;
      if (factor === null) {
        await this.event(
          tx,
          'staff.sign_in_failed',
          principal.userId,
          fingerprint,
          'step_up',
          'WARNING',
        );
        return false;
      }
      const count = await tx.$executeRaw`
        UPDATE app.user_sessions SET mfa_at = clock_timestamp(), mfa_network_fingerprint = ${new Uint8Array(fingerprint)}
         WHERE id = ${principal.sessionId}::uuid AND user_id = ${principal.userId}::uuid
           AND audience = 'STAFF' AND revoked_at IS NULL`;
      if (count !== 1) {
        return false;
      }
      await this.event(
        tx,
        'staff.step_up',
        principal.userId,
        fingerprint,
        'totp',
      );
      return true;
    });
  }

  async createAccount(
    owner: Principal,
    input: { loginName: string; locale: 'ar' | 'en'; network: string },
  ): Promise<{ userId: string; inviteToken: string }> {
    if (!LOGIN_NAME.test(input.loginName)) {
      throw new LoginNameError();
    }
    const network = this.networks.of(input.network);
    return runAsActor(this.prisma.client, owner.userId, async (tx) => {
      const user = await tx.user.create({
        data: { kind: 'STAFF', locale: input.locale },
      });
      await tx.$executeRaw`
        INSERT INTO app.staff_accounts (user_id, login_name, created_by)
        VALUES (${user.id}::uuid, ${input.loginName}, ${owner.userId}::uuid)`;
      const inviteToken = await this.insertInvite(tx, user.id, owner.userId);
      await this.event(tx, 'staff.account_created', user.id, network, 'invite');
      return { userId: user.id, inviteToken };
    }).catch(mapDatabase);
  }

  async reset(
    owner: Principal,
    userId: string,
    network: string,
  ): Promise<{ inviteToken: string }> {
    const fingerprint = this.networks.of(network);
    return runAsActor(this.prisma.client, owner.userId, async (tx) => {
      const found = await tx.$queryRaw<{ user_id: string }[]>`
        SELECT user_id FROM app.staff_accounts WHERE user_id = ${userId}::uuid`;
      if (found.length === 0) {
        throw new StaffNotFoundError();
      }
      await tx.$executeRaw`
        UPDATE app.staff_invites SET revoked_at = clock_timestamp()
         WHERE user_id = ${userId}::uuid AND used_at IS NULL AND revoked_at IS NULL`;
      await tx.$executeRaw`
        UPDATE app.staff_credentials SET revoked_at = clock_timestamp(), revoked_by = ${owner.userId}::uuid
         WHERE user_id = ${userId}::uuid AND revoked_at IS NULL`;
      const inviteToken = await this.insertInvite(tx, userId, owner.userId);
      await this.event(
        tx,
        'staff.credential_reset',
        userId,
        fingerprint,
        'owner_reset',
        'WARNING',
      );
      return { inviteToken };
    }).catch(mapDatabase);
  }

  async startInvite(token: string): Promise<{ secret: string; uri: string }> {
    return runAsActor(this.prisma.client, null, async (tx) => {
      const invite = await this.openInvite(tx, token);
      const secret = newTotpSecret();
      const sealed = this.cipher.seal(
        'staff_invites.totp_ciphertext',
        toBase32(secret),
      );
      await tx.$executeRaw`
        UPDATE app.staff_invites SET totp_ciphertext = ${new Uint8Array(sealed.ciphertext)},
               totp_key_version = ${sealed.keyVersion}::smallint
         WHERE id = ${invite.id}::uuid`;
      return {
        secret: toBase32(secret),
        uri: otpauthUri(secret, invite.login_name),
      };
    });
  }

  async completeInvite(input: {
    token: string;
    password: string;
    code: string;
    network: string;
  }): Promise<string[]> {
    const network = this.networks.of(input.network);
    return runAsActor(this.prisma.client, null, async (tx) => {
      const invite = await this.openInvite(tx, input.token);
      if (invite.totp_ciphertext === null || invite.totp_key_version === null) {
        throw new InviteError('totp not started');
      }
      const problem = passwordProblem(input.password, invite.login_name);
      if (problem !== null) {
        throw new WeakPasswordError(problem);
      }
      const base32 = this.cipher.open('staff_invites.totp_ciphertext', {
        ciphertext: Buffer.from(invite.totp_ciphertext),
        keyVersion: invite.totp_key_version,
      });
      const step = matchTotp(
        fromBase32(base32),
        input.code,
        this.clock.nowSeconds(),
        null,
      );
      if (step === null) {
        throw new InviteCodeError();
      }
      const passwordHash = await this.gate.run(() =>
        argon2.hash(input.password, { type: argon2.argon2id }),
      );
      await tx.$executeRaw`UPDATE app.staff_invites SET used_at = clock_timestamp() WHERE id = ${invite.id}::uuid`;
      const sealed = this.cipher.seal(
        'staff_credentials.totp_ciphertext',
        base32,
      );
      const created = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version, totp_last_step)
        VALUES (${invite.user_id}::uuid, ${passwordHash}, ${new Uint8Array(sealed.ciphertext)},
                ${sealed.keyVersion}::smallint, ${step}::bigint)
        RETURNING id`;
      const codes = Array.from({ length: RECOVERY_CODES }, () =>
        newRecoveryCode(),
      );
      for (const code of codes) {
        const hash = recoveryCodeHash(
          created[0].id,
          normalizeRecoveryCode(code) ?? '',
        );
        await tx.$executeRaw`
          INSERT INTO app.staff_recovery_codes (credential_id, code_hash)
          VALUES (${created[0].id}::uuid, ${new Uint8Array(hash)})`;
      }
      await this.event(tx, 'staff.enrolled', invite.user_id, network, 'invite');
      return codes;
    });
  }

  private async openInvite(tx: Prisma.TransactionClient, token: string) {
    const rows = await tx.$queryRaw<
      {
        id: string;
        user_id: string;
        login_name: string;
        totp_ciphertext: Buffer | null;
        totp_key_version: number | null;
      }[]
    >`
      SELECT i.id, i.user_id, a.login_name, i.totp_ciphertext, i.totp_key_version
        FROM app.staff_invites i JOIN app.staff_accounts a ON a.user_id = i.user_id
        JOIN app.users u ON u.id = i.user_id
       WHERE i.token_hash = ${new Uint8Array(inviteHash(token))}
         AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp()
         AND u.status = 'ACTIVE'
       FOR UPDATE OF i`;
    if (rows.length === 0) {
      throw new InviteError('invite is not valid');
    }
    return rows[0];
  }

  private async insertInvite(
    tx: Prisma.TransactionClient,
    userId: string,
    createdBy: string,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await tx.$executeRaw`
      INSERT INTO app.staff_invites (user_id, token_hash, created_by, expires_at)
      VALUES (${userId}::uuid, ${new Uint8Array(inviteHash(token))}, ${createdBy}::uuid, clock_timestamp())`;
    return token;
  }

  private async secondFactor(
    tx: Prisma.TransactionClient,
    credential: Credential,
    code: string,
    allowRecovery: boolean,
  ): Promise<'totp' | 'recovery_code' | null> {
    if (/^[0-9]{6}$/.test(code)) {
      const base32 = this.cipher.open('staff_credentials.totp_ciphertext', {
        ciphertext: Buffer.from(credential.totp_ciphertext),
        keyVersion: credential.totp_key_version,
      });
      const step = matchTotp(
        fromBase32(base32),
        code,
        this.clock.nowSeconds(),
        credential.totp_last_step === null
          ? null
          : BigInt(credential.totp_last_step),
      );
      if (step === null) {
        return null;
      }
      const count = await tx.$executeRaw`
        UPDATE app.staff_credentials SET totp_last_step = ${step}::bigint
         WHERE id = ${credential.credential_id}::uuid AND revoked_at IS NULL
           AND (totp_last_step IS NULL OR totp_last_step < ${step}::bigint)`;
      return count === 1 ? 'totp' : null;
    }
    const recovery = allowRecovery ? normalizeRecoveryCode(code) : null;
    if (recovery === null) {
      return null;
    }
    const count = await tx.$executeRaw`
      UPDATE app.staff_recovery_codes SET used_at = clock_timestamp()
       WHERE credential_id = ${credential.credential_id}::uuid
         AND code_hash = ${new Uint8Array(recoveryCodeHash(credential.credential_id, recovery))}
         AND used_at IS NULL`;
    return count === 1 ? 'recovery_code' : null;
  }

  private async account(
    tx: Prisma.TransactionClient,
    name: string,
  ): Promise<Account | undefined> {
    const rows = await tx.$queryRaw<Account[]>`
      SELECT a.user_id, u.status::text AS status, c.id AS credential_id, c.password_hash,
             c.totp_ciphertext, c.totp_key_version, c.totp_last_step
        FROM app.staff_accounts a
        JOIN app.users u ON u.id = a.user_id
        LEFT JOIN app.staff_credentials c ON c.user_id = a.user_id AND c.revoked_at IS NULL
       WHERE a.login_name = ${name}`;
    return rows[0];
  }

  private async lock(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('staff:' || ${userId}, 0))`;
  }

  private async paused(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<{ paused: boolean }[]>`
      SELECT coalesce(bool_or(burst >= ${SIGN_IN_PAUSE.failures}
               AND occurred_at > clock_timestamp() - ${SIGN_IN_PAUSE.pauseMinutes}::int * interval '1 minute'), false) AS paused
        FROM (
          SELECT occurred_at,
                 count(*) OVER (ORDER BY occurred_at
                                RANGE BETWEEN ${SIGN_IN_PAUSE.windowMinutes}::int * interval '1 minute' PRECEDING AND CURRENT ROW) AS burst
            FROM app.security_events
           WHERE subject_user_id = ${userId}::uuid AND event_type = 'staff.sign_in_failed'
             AND occurred_at > clock_timestamp() - ${SIGN_IN_PAUSE.windowMinutes + SIGN_IN_PAUSE.pauseMinutes}::int * interval '1 minute'
        ) w`;
    return rows[0].paused;
  }

  private event(
    tx: Prisma.TransactionClient,
    type: string,
    userId: string | null,
    network: Buffer,
    reason: string,
    severity: Severity = 'INFO',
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
