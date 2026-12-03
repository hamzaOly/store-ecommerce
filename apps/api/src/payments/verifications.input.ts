import { isUuid } from '../admin/catalog-admin.input.js';
import { fields, invalid, text } from '../auth/body.js';
import {
  filsAmount,
  printable,
  receiptOf,
  walletCode,
} from './claims.input.js';

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const EARLIEST = Date.parse('2020-01-01T00:00:00Z');

export type VerificationInput = {
  walletCode: string;
  transactionReference: string;
  amountFils: number;
  creditedAt: Date;
  evidence: Buffer;
  claimId: string | null;
};

export function parseVerification(body: unknown): VerificationInput {
  const input = fields(body, [
    'walletCode',
    'transactionReference',
    'amountFils',
    'creditedAt',
    'evidence',
    'claimId',
  ]);
  const reference = text(input, 'transactionReference', 128);
  if (reference !== reference.trim()) {
    throw invalid();
  }
  const at = input.creditedAt;
  if (typeof at !== 'string' || !INSTANT.test(at)) {
    throw invalid();
  }
  const credited = new Date(at);
  if (Number.isNaN(credited.getTime()) || credited.getTime() < EARLIEST) {
    throw invalid();
  }
  let claimId: string | null = null;
  if (input.claimId !== undefined) {
    if (!isUuid(input.claimId)) {
      throw invalid();
    }
    claimId = input.claimId;
  }
  return {
    walletCode: walletCode(input.walletCode),
    transactionReference: printable(reference),
    amountFils: filsAmount(input.amountFils),
    creditedAt: credited,
    evidence: receiptOf(input.evidence),
    claimId,
  };
}
