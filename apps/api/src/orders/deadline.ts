import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export type Deadline = { kind: 'HOLD' | 'SETTLEMENT'; at: string } | null;

export async function loadDeadlines(
  tx: Tx,
  orderIds: string[],
): Promise<Map<string, Deadline>> {
  const result = new Map<string, Deadline>();
  if (orderIds.length === 0) {
    return result;
  }
  const rows = await tx.$queryRaw<
    { id: string; kind: 'HOLD' | 'SETTLEMENT' | null; at: Date | null }[]
  >`
    SELECT o.id,
           CASE
             WHEN o.payment_status = 'UNDERPAID' THEN 'SETTLEMENT'
             WHEN o.payment_status IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER') THEN 'HOLD'
           END AS kind,
           CASE
             WHEN o.payment_status = 'UNDERPAID' THEN
               (SELECT min(m.created_at) FROM app.payment_mismatches m
                 WHERE m.order_id = o.id AND m.kind = 'UNDERPAID')
               + make_interval(mins => (
                   SELECT p.settlement_window_minutes FROM app.payment_policies p
                    WHERE p.active_from <= clock_timestamp()
                    ORDER BY p.active_from DESC, p.version DESC LIMIT 1))
             WHEN o.payment_status IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER')
                  AND NOT EXISTS (
                    SELECT 1 FROM app.message_receipt_confirmations c
                     WHERE c.order_id = o.id AND c.sender_phone_matched) THEN
               (SELECT min(r.expires_at) FROM app.stock_reservations r
                  JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
                 WHERE a.order_id = o.id AND r.status IN ('ACTIVE', 'EXTENDED'))
           END AS at
      FROM app.orders o
     WHERE o.id = ANY(${orderIds}::uuid[]) AND o.status = 'OPEN'`;
  for (const row of rows) {
    result.set(
      row.id,
      row.kind === null || row.at === null
        ? null
        : { kind: row.kind, at: row.at.toISOString() },
    );
  }
  return result;
}
