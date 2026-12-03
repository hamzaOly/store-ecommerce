import { fields, invalid, text } from '../auth/body.js';

const COMMUNICATION = [
  'ORDER_CREATED',
  'AWAITING_WHATSAPP_MESSAGE',
  'MESSAGE_MANUALLY_CONFIRMED',
  'CONTACT_IN_PROGRESS',
  'CONTACT_EXCEPTION',
] as const;
const PAYMENT = [
  'AWAITING_WALLET_INSTRUCTIONS',
  'AWAITING_TRANSFER',
  'CUSTOMER_CLAIMED_TRANSFER',
  'FINANCE_REVIEW',
  'PAID_VERIFIED',
  'UNDERPAID',
  'OVERPAID',
  'PAYMENT_EXCEPTION',
  'REFUND_DUE',
  'PARTIAL_REFUND',
  'REFUNDED',
] as const;

export type InboxQuery = {
  communication?: string;
  payment?: string;
  limit: number;
  offset: number;
};

export function parseInboxQuery(query: Record<string, unknown>): InboxQuery {
  if (
    Object.keys(query).some(
      (k) => !['communication', 'payment', 'limit', 'offset'].includes(k),
    )
  ) {
    throw invalid();
  }
  const result: InboxQuery = { limit: 25, offset: 0 };
  const pick = (
    key: 'communication' | 'payment',
    allowed: readonly string[],
  ) => {
    const raw = query[key];
    if (raw !== undefined) {
      if (typeof raw !== 'string' || !allowed.includes(raw)) {
        throw invalid();
      }
      result[key] = raw;
    }
  };
  pick('communication', COMMUNICATION);
  pick('payment', PAYMENT);
  for (const key of ['limit', 'offset'] as const) {
    const raw = query[key];
    if (raw !== undefined) {
      if (typeof raw !== 'string' || !/^[0-9]{1,6}$/.test(raw)) {
        throw invalid();
      }
      result[key] = Number(raw);
    }
  }
  if (result.limit < 1 || result.limit > 100) {
    throw invalid();
  }
  return result;
}

export function parseReceipt(body: unknown): { senderPhone: string } {
  const input = fields(body, ['senderPhone']);
  return { senderPhone: text(input, 'senderPhone', 32) };
}
