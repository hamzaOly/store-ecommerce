import type { Prisma } from '../generated/prisma/client.js';

export const HOLD_ABUSE = { max: 5, windowHours: 24 } as const;

export class CheckoutPausedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('checkout paused');
  }
}

export async function assertNotHoarding(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<{ until: Date }[]>`
    SELECT x.released + make_interval(hours => ${HOLD_ABUSE.windowHours}::int) AS until
      FROM (
        SELECT o.id, max(r.updated_at) AS released
          FROM app.orders o
          JOIN app.fulfillment_allocations a ON a.order_id = o.id
          JOIN app.stock_reservations r ON r.allocation_id = a.id AND r.status = 'RELEASED'
         WHERE o.user_id = ${userId}::uuid
           AND o.payment_status IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER')
           AND NOT EXISTS (
             SELECT 1 FROM app.message_receipt_confirmations c
              WHERE c.order_id = o.id AND c.sender_phone_matched)
         GROUP BY o.id
        HAVING max(r.updated_at) > clock_timestamp() - make_interval(hours => ${HOLD_ABUSE.windowHours}::int)
      ) x
     ORDER BY x.released DESC
     LIMIT 1 OFFSET ${HOLD_ABUSE.max - 1}`;
  if (rows.length > 0) {
    const wait = Math.ceil((rows[0].until.getTime() - Date.now()) / 1000);
    throw new CheckoutPausedError(Math.max(1, wait));
  }
}
