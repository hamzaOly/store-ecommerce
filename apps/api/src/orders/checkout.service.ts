import { randomBytes } from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { conflict, mapError, type Rule } from '../admin/errors.js';
import { SecurityEventService } from '../audit/security-event.service.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../money/currency.js';
import { FinanceAlertService } from '../notify/finance-alert.service.js';
import { AllocationError, allocateOrder } from './allocation.js';
import { FEE_NOTICE_VERSION, type CheckoutInput } from './checkout.input.js';
import { priceLines, type PricedLine, type WantedLine } from './order-lines.js';
import { assertNotHoarding, CheckoutPausedError } from './hold-abuse.js';
import { loadOrderView, type OrderView } from './order-view.js';

type Tx = Prisma.TransactionClient;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ATTEMPTS = 5;
const NONE = '00000000-0000-0000-0000-000000000000';

const RULES: Rule[] = [
  ['open order limit reached', 'open_order_limit'],
  ['no active order policy', 'checkout_unavailable'],
];

export function newReference(): string {
  const part = (): string =>
    Array.from(randomBytes(4), (b) => ALPHABET[b & 31]).join('');
  return `ST-${part()}-${part()}`;
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
    private readonly alerts: FinanceAlertService,
    private readonly events: SecurityEventService,
  ) {}

  async place(
    userId: string,
    input: CheckoutInput,
  ): Promise<{ order: OrderView; replayed: boolean }> {
    try {
      const result = await runAsActor(this.prisma.client, userId, (tx) =>
        this.run(tx, userId, input),
      );
      if (!result.replayed) {
        this.alerts.orderPlaced(result.order);
      }
      return result;
    } catch (error) {
      if (error instanceof CheckoutPausedError) {
        await this.events.record({
          type: 'checkout.paused',
          severity: 'WARNING',
          network: null,
          reason: 'hold_abuse',
          userId,
        });
        throw new HttpException(
          {
            error: 'checkout_paused',
            retryAfterSeconds: error.retryAfterSeconds,
          },
          HttpStatus.TOO_MANY_REQUESTS,
          { cause: error },
        );
      }
      if (error instanceof AllocationError) {
        throw conflict(
          error.reason === 'insufficient_stock'
            ? 'insufficient_stock'
            : 'unavailable',
        );
      }
      return mapError(error, RULES);
    }
  }

  private async existing(
    tx: Tx,
    userId: string,
    input: CheckoutInput,
  ): Promise<{ order: OrderView; replayed: true } | null> {
    const rows = await tx.$queryRaw<
      { id: string; method: string; currency: string }[]
    >`
      SELECT o.id, v.delivery_method::text AS method, v.currency
        FROM app.orders o
        JOIN app.order_versions v ON v.order_id = o.id AND v.version_number = 1
       WHERE o.user_id = ${userId}::uuid AND o.checkout_key = ${input.key}`;
    if (rows.length === 0) {
      return null;
    }
    if (
      rows[0].method !== input.method ||
      rows[0].currency !== input.currency
    ) {
      throw conflict('checkout_key_conflict');
    }
    return { order: await loadOrderView(tx, rows[0].id), replayed: true };
  }

  private async run(
    tx: Tx,
    userId: string,
    input: CheckoutInput,
  ): Promise<{ order: OrderView; replayed: boolean }> {
    const cart = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.carts WHERE user_id = ${userId}::uuid FOR UPDATE`;
    const again = await this.existing(tx, userId, input);
    if (again !== null) {
      return again;
    }
    await assertNotHoarding(tx, userId);
    const phone = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.user_phones
       WHERE user_id = ${userId}::uuid AND verified_at IS NOT NULL AND removed_at IS NULL
       ORDER BY verified_at DESC LIMIT 1`;
    if (phone.length === 0) {
      throw new ForbiddenException({ error: 'phone_not_verified' });
    }
    const lines = await this.lines(tx, cart[0]?.id ?? null, input.currency);
    const orderId = await this.insertOrder(tx, userId, phone[0].id, input.key);
    const total = lines.reduce(
      (sum, l) => sum + l.amount * BigInt(l.quantity),
      0n,
    );
    await this.insertVersion(tx, orderId, input, total);
    for (const l of lines) {
      await tx.$executeRaw`
        INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils)
        VALUES ((SELECT id FROM app.order_versions WHERE order_id = ${orderId}::uuid AND version_number = 1),
                ${l.variantId}::uuid, ${l.priceId}::uuid, ${l.sku}, ${l.nameAr}, ${l.nameEn},
                ${l.quantity}, ${l.amount}, ${l.amount * BigInt(l.quantity)})`;
    }
    await allocateOrder(tx, orderId);
    await tx.$executeRaw`
      DELETE FROM app.cart_items WHERE cart_id IN (SELECT id FROM app.carts WHERE user_id = ${userId}::uuid)`;
    await recordAudit(tx, {
      actorId: userId,
      entityType: 'order',
      entityId: orderId,
      action: 'create',
      details: {
        deliveryMethod: input.method,
        lines: lines.length,
        currency: input.currency,
        ...(input.method === 'DELIVERY' ? { country: input.country } : {}),
      },
    });
    return { order: await loadOrderView(tx, orderId), replayed: false };
  }

  private async lines(
    tx: Tx,
    cart: string | null,
    currency: Currency,
  ): Promise<PricedLine[]> {
    const wanted =
      cart === null
        ? []
        : await tx.$queryRaw<WantedLine[]>`
            SELECT variant_id AS "variantId", quantity FROM app.cart_items
             WHERE cart_id = ${cart}::uuid ORDER BY created_at, id`;
    if (wanted.length === 0) {
      throw conflict('cart_empty');
    }
    return priceLines(tx, wanted, currency);
  }

  private async insertOrder(
    tx: Tx,
    userId: string,
    phoneId: string,
    key: string,
  ): Promise<string> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at)
        VALUES (${newReference()}, ${userId}::uuid, ${phoneId}::uuid, ${new Uint8Array(32)}, ${key}, ${NONE}::uuid, now())
        ON CONFLICT DO NOTHING
        RETURNING id`;
      if (rows.length > 0) {
        return rows[0].id;
      }
    }
    throw new Error('order reference could not be generated');
  }

  private async insertVersion(
    tx: Tx,
    orderId: string,
    input: CheckoutInput,
    total: bigint,
  ): Promise<void> {
    if (input.method === 'PICKUP') {
      await tx.$executeRaw`
        INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils, currency, consented_at)
        VALUES (${orderId}::uuid, 1, 'PICKUP', ${total}, ${input.currency}, now())`;
      return;
    }
    if (input.feeNotice !== FEE_NOTICE_VERSION) {
      throw conflict('fee_notice_outdated');
    }
    const sealed = this.cipher.seal(
      'order_versions.address_ciphertext',
      JSON.stringify(input.address),
    );
    await tx.$executeRaw`
      INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, products_total_fils, currency, destination_country, consented_at)
      VALUES (${orderId}::uuid, 1, 'DELIVERY', ${new Uint8Array(sealed.ciphertext)}, ${sealed.keyVersion}, ${input.feeNotice}, ${total}, ${input.currency}, ${input.country}, now())`;
  }
}
