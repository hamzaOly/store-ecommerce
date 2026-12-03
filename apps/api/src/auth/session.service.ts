import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { NetworkFingerprint } from '../crypto/network.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { recordSecurityEvent } from '../identity/security-events.js';
import {
  LAST_SEEN_WRITE_SECONDS,
  MAX_ACTIVE_SESSIONS,
  SESSION_POLICY,
  STEP_UP_SECONDS,
  type Audience,
  type Strength,
} from './session-policy.js';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export type Principal = {
  sessionId: string;
  userId: string;
  audience: Audience;
  strength: Strength;
  expiresAt: Date;
  mfaFresh: boolean;
};

export type Issued = { token: string; expiresAt: Date };

export type SessionView = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  expiresAt: Date;
  current: boolean;
};

export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly networks: NetworkFingerprint,
  ) {}

  async create(input: {
    userId: string;
    audience: Audience;
    strength: Strength;
    network: string;
    replacing?: string | null;
  }): Promise<Issued> {
    const token = randomBytes(32).toString('base64url');
    const fingerprint = this.networks.of(input.network);
    const seconds = SESSION_POLICY[input.audience].absoluteSeconds;
    const expiresAt = await runAsActor(
      this.prisma.client,
      input.userId,
      async (tx) => {
        if (input.replacing) {
          await this.revokeByToken(tx, input.replacing, input.network);
        }
        const rows = await tx.$queryRaw<{ expires_at: Date }[]>`
          WITH t AS (SELECT clock_timestamp() AS at)
          INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, mfa_at, network_fingerprint, mfa_network_fingerprint)
          SELECT ${input.userId}::uuid, ${input.audience}::app.session_audience, ${new Uint8Array(tokenHash(token))},
                 ${input.strength}::app.auth_strength, t.at, t.at + ${seconds}::int * interval '1 second',
                 CASE WHEN ${input.audience} = 'STAFF' THEN t.at END,
                 ${new Uint8Array(fingerprint)}::bytea,
                 CASE WHEN ${input.audience} = 'STAFF' THEN ${new Uint8Array(fingerprint)}::bytea END
            FROM t
          RETURNING expires_at`;
        await this.event(tx, 'session.created', input.userId, input.network);
        await this.enforceLimit(tx, input.userId, input.audience, fingerprint);
        return rows[0].expires_at;
      },
    );
    return { token, expiresAt };
  }

  async authenticate(
    token: string | undefined,
    audience: Audience,
    network?: string,
  ): Promise<Principal | null> {
    if (token === undefined || !TOKEN.test(token)) {
      return null;
    }
    const policy = SESSION_POLICY[audience];
    return runAsActor(this.prisma.client, null, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          user_id: string;
          auth_strength: Strength;
          expires_at: Date;
          stale: boolean;
          mfa_fresh: boolean;
          network_fingerprint: Buffer | null;
          mfa_network_fingerprint: Buffer | null;
        }[]
      >`
        SELECT s.id, s.user_id, s.auth_strength::text AS auth_strength, s.expires_at,
               s.network_fingerprint, s.mfa_network_fingerprint,
               s.last_seen_at IS NULL OR s.last_seen_at < clock_timestamp() - ${LAST_SEEN_WRITE_SECONDS}::int * interval '1 second' AS stale,
               coalesce(s.mfa_at > clock_timestamp() - ${STEP_UP_SECONDS}::int * interval '1 second', false) AS mfa_fresh
          FROM app.user_sessions s JOIN app.users u ON u.id = s.user_id
         WHERE s.token_hash = ${new Uint8Array(tokenHash(token))}
           AND s.audience = ${audience}::app.session_audience
           AND u.kind::text = ${audience}
           AND u.status = 'ACTIVE'
           AND s.revoked_at IS NULL
           AND s.expires_at > clock_timestamp()
           AND coalesce(s.last_seen_at, s.created_at) > clock_timestamp() - ${policy.idleSeconds}::int * interval '1 second'`;
      if (rows.length === 0) {
        return null;
      }
      const row = rows[0];
      if (row.stale) {
        await tx.$executeRaw`UPDATE app.user_sessions SET last_seen_at = clock_timestamp() WHERE id = ${row.id}::uuid AND revoked_at IS NULL`;
      }
      let mfaFresh = row.mfa_fresh;
      if (network !== undefined) {
        const current = this.networks.of(network);
        const same = (stored: Buffer | null): boolean =>
          stored === null || Buffer.compare(Buffer.from(stored), current) === 0;
        if (!same(row.network_fingerprint)) {
          await tx.$executeRaw`UPDATE app.user_sessions SET network_fingerprint = ${new Uint8Array(current)} WHERE id = ${row.id}::uuid AND revoked_at IS NULL`;
          await recordSecurityEvent(tx, {
            type: 'session.network_changed',
            severity: audience === 'STAFF' ? 'WARNING' : 'INFO',
            correlationId: randomUUID(),
            userId: row.user_id,
            network: current,
          });
        }
        if (audience === 'STAFF' && !same(row.mfa_network_fingerprint)) {
          mfaFresh = false;
        }
      }
      return {
        sessionId: row.id,
        userId: row.user_id,
        audience,
        strength: row.auth_strength,
        expiresAt: row.expires_at,
        mfaFresh,
      };
    });
  }

  async markMfa(principal: Principal): Promise<boolean> {
    return runAsActor(this.prisma.client, principal.userId, async (tx) => {
      const count = await tx.$executeRaw`
        UPDATE app.user_sessions SET mfa_at = clock_timestamp(), mfa_network_fingerprint = network_fingerprint
         WHERE id = ${principal.sessionId}::uuid AND user_id = ${principal.userId}::uuid
           AND audience = 'STAFF' AND revoked_at IS NULL`;
      return count === 1;
    });
  }

  async rotate(
    principal: Principal,
    strength: Strength,
    network: string,
  ): Promise<Issued | null> {
    const token = randomBytes(32).toString('base64url');
    return runAsActor(this.prisma.client, principal.userId, async (tx) => {
      const old = await tx.$queryRaw<{ expires_at: Date }[]>`
        UPDATE app.user_sessions SET revoked_at = clock_timestamp()
         WHERE id = ${principal.sessionId}::uuid AND user_id = ${principal.userId}::uuid
           AND audience = 'CUSTOMER' AND revoked_at IS NULL AND expires_at > clock_timestamp()
        RETURNING expires_at`;
      if (old.length === 0) {
        return null;
      }
      await tx.$executeRaw`
        INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, network_fingerprint)
        VALUES (${principal.userId}::uuid, 'CUSTOMER', ${new Uint8Array(tokenHash(token))},
                ${strength}::app.auth_strength, clock_timestamp(), ${old[0].expires_at},
                ${new Uint8Array(this.networks.of(network))})`;
      await this.event(tx, 'session.rotated', principal.userId, network);
      return { token, expiresAt: old[0].expires_at };
    });
  }

  async signOut(principal: Principal, network: string): Promise<void> {
    await this.revoke(principal, principal.sessionId, network);
  }

  async revoke(
    principal: Principal,
    sessionId: string,
    network: string,
  ): Promise<boolean> {
    return runAsActor(this.prisma.client, principal.userId, async (tx) => {
      const count = await tx.$executeRaw`
        UPDATE app.user_sessions SET revoked_at = clock_timestamp()
         WHERE id = ${sessionId}::uuid AND user_id = ${principal.userId}::uuid
           AND audience = ${principal.audience}::app.session_audience AND revoked_at IS NULL`;
      if (count === 1) {
        await this.event(tx, 'session.revoked', principal.userId, network);
      }
      return count === 1;
    });
  }

  async list(principal: Principal): Promise<SessionView[]> {
    const idle = SESSION_POLICY[principal.audience].idleSeconds;
    return runAsActor(this.prisma.client, principal.userId, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          created_at: Date;
          last_seen_at: Date | null;
          expires_at: Date;
        }[]
      >`
        SELECT id, created_at, last_seen_at, expires_at FROM app.user_sessions
         WHERE user_id = ${principal.userId}::uuid
           AND audience = ${principal.audience}::app.session_audience
           AND revoked_at IS NULL AND expires_at > clock_timestamp()
           AND coalesce(last_seen_at, created_at) > clock_timestamp() - ${idle}::int * interval '1 second'
         ORDER BY created_at DESC, id`;
      return rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        expiresAt: r.expires_at,
        current: r.id === principal.sessionId,
      }));
    });
  }

  private async enforceLimit(
    tx: Prisma.TransactionClient,
    userId: string,
    audience: Audience,
    fingerprint: Buffer,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('app.sessions'), hashtext(${userId}))`;
    const idle = SESSION_POLICY[audience].idleSeconds;
    const extra = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.user_sessions
       WHERE user_id = ${userId}::uuid AND audience = ${audience}::app.session_audience
         AND revoked_at IS NULL AND expires_at > clock_timestamp()
         AND coalesce(last_seen_at, created_at) > clock_timestamp() - ${idle}::int * interval '1 second'
       ORDER BY created_at DESC, id
      OFFSET ${MAX_ACTIVE_SESSIONS[audience]}`;
    for (const row of extra) {
      await tx.$executeRaw`UPDATE app.user_sessions SET revoked_at = clock_timestamp() WHERE id = ${row.id}::uuid AND revoked_at IS NULL`;
      await recordSecurityEvent(tx, {
        type: 'session.limit_revoked',
        severity: 'WARNING',
        correlationId: randomUUID(),
        userId,
        network: fingerprint,
        reason: audience,
      });
    }
  }

  private async revokeByToken(
    tx: Prisma.TransactionClient,
    token: string,
    network: string,
  ): Promise<void> {
    if (!TOKEN.test(token)) {
      return;
    }
    const rows = await tx.$queryRaw<{ user_id: string }[]>`
      UPDATE app.user_sessions SET revoked_at = clock_timestamp()
       WHERE token_hash = ${new Uint8Array(tokenHash(token))} AND revoked_at IS NULL
      RETURNING user_id`;
    for (const row of rows) {
      await this.event(tx, 'session.revoked', row.user_id, network);
    }
  }

  private event(
    tx: Prisma.TransactionClient,
    type: string,
    userId: string,
    network: string,
  ): Promise<void> {
    return recordSecurityEvent(tx, {
      type,
      severity: 'INFO',
      correlationId: randomUUID(),
      userId,
      network: this.networks.of(network),
    });
  }
}
