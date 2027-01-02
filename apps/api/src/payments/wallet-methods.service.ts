import { Injectable } from '@nestjs/common';
import { conflict, mapError } from '../admin/errors.js';
import { recordAudit } from '../audit/audit-trail.js';
import { FieldCipher, FieldCipherError } from '../crypto/field-cipher.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { ONLINE_WALLET } from './claims.service.js';
import type { WalletMethodInput } from './wallet-methods.input.js';

export type WalletMethodView = {
  id: string;
  code: string;
  version: number;
  nameAr: string;
  nameEn: string;
  active: boolean;
  createdAt: string;
};

export type FinanceWallet = WalletMethodView & { payee: string | null };

type Row = {
  id: string;
  code: string;
  version: number;
  nameAr: string;
  nameEn: string;
  active: boolean;
  payee: Buffer;
  keyVersion: number;
  createdAt: Date;
};

function view(row: Row): WalletMethodView {
  return {
    id: row.id,
    code: row.code,
    version: row.version,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class WalletMethodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
  ) {}

  async create(
    actor: string,
    input: WalletMethodInput,
  ): Promise<WalletMethodView> {
    if (input.code === ONLINE_WALLET) {
      throw conflict('wallet_online_only');
    }
    const sealed = this.cipher.seal(
      'wallet_methods.payee_ciphertext',
      input.payee,
    );
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('app.wallet'), hashtext(${input.code}))`;
        const rows = await tx.$queryRaw<Row[]>`
          INSERT INTO app.wallet_methods (code, version, name_ar, name_en, active, payee_ciphertext, payee_key_version, active_from, created_by)
          VALUES (${input.code},
                  (SELECT coalesce(max(version), 0) + 1 FROM app.wallet_methods WHERE code = ${input.code}),
                  ${input.nameAr}, ${input.nameEn}, ${input.active},
                  ${new Uint8Array(sealed.ciphertext)}, ${sealed.keyVersion}, clock_timestamp(), ${actor}::uuid)
          RETURNING id, code, version, name_ar AS "nameAr", name_en AS "nameEn", active,
                    payee_ciphertext AS payee, payee_key_version AS "keyVersion", created_at AS "createdAt"`;
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'wallet_method',
          entityId: rows[0].id,
          action: 'wallet.create',
          details: {
            code: input.code,
            version: rows[0].version,
            active: input.active,
          },
        });
        return view(rows[0]);
      });
    } catch (error) {
      return mapError(error);
    }
  }

  async versions(actor: string): Promise<{ items: WalletMethodView[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT id, code, version, name_ar AS "nameAr", name_en AS "nameEn", active,
               payee_ciphertext AS payee, payee_key_version AS "keyVersion", created_at AS "createdAt"
          FROM app.wallet_methods ORDER BY code, version DESC LIMIT 200`;
      return { items: rows.map(view) };
    });
  }

  async financeList(actor: string): Promise<{ items: FinanceWallet[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT DISTINCT ON (code) id, code, version, name_ar AS "nameAr", name_en AS "nameEn", active,
               payee_ciphertext AS payee, payee_key_version AS "keyVersion", created_at AS "createdAt"
          FROM app.wallet_methods ORDER BY code, version DESC`;
      const active = rows.filter((r) => r.active);
      const items = active.map((r) => ({
        ...view(r),
        payee: r.code === ONLINE_WALLET ? null : this.reveal(r),
      }));
      for (const r of active.filter((a) => a.code !== ONLINE_WALLET)) {
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'wallet_method',
          entityId: r.id,
          action: 'wallet.payee_view',
          details: { code: r.code, version: r.version },
        });
      }
      return { items };
    });
  }

  private reveal(row: Row): string | null {
    try {
      return this.cipher.open('wallet_methods.payee_ciphertext', {
        ciphertext: Buffer.from(row.payee),
        keyVersion: row.keyVersion,
      });
    } catch (error) {
      if (error instanceof FieldCipherError) {
        return null;
      }
      throw error;
    }
  }

  async publicList(): Promise<{
    items: { code: string; nameAr: string; nameEn: string }[];
  }> {
    return runAsActor(this.prisma.client, null, async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT DISTINCT ON (code) id, code, version, name_ar AS "nameAr", name_en AS "nameEn", active,
               payee_ciphertext AS payee, payee_key_version AS "keyVersion", created_at AS "createdAt"
          FROM app.wallet_methods ORDER BY code, version DESC`;
      return {
        items: rows
          .filter((r) => r.active && r.code !== ONLINE_WALLET)
          .map((r) => ({ code: r.code, nameAr: r.nameAr, nameEn: r.nameEn })),
      };
    });
  }
}
