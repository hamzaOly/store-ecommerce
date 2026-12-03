import { randomBytes } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { conflict, mapError, type Rule } from '../admin/errors.js';
import { CART } from '../cart/cart.service.js';
import { LIVE_CATEGORIES } from '../catalog/catalog.service.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { AllocationError, allocateOrder } from './allocation.js';
import { FEE_NOTICE_VERSION, type CheckoutInput } from './checkout.input.js';

type Tx = Prisma.TransactionClient;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ATTEMPTS = 5;
const NONE = '00000000-0000-0000-0000-000000000000';

const RULES: Rule[] = [
  ['open order limit reached', 'open_order_limit'],
  ['no active order policy', 'checkout_unavailable'],
];

export type OrderView = {
  reference: string;
  status: string;
  communicationStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryMethod: string;
  productsTotalFils: number;
  currency: string;
  items: {
    variantId: string;
    sku: string;
    nameAr: string;
    nameEn: string;
    quantity: number;
    unitPriceFils: number;
    lineTotalFils: number;
  }[];
  holdsUntil: string | null;
  createdAt: string;
};

type Line = {
  variantId: string;
  quantity: number;
  sku: string;
  nameAr: string;
  nameEn: string;
  priceId: string;
  amount: bigint;
};

export function newReference(): string {
  const part = (): string =>
    Array.from(randomBytes(4), (b) => ALPHABET[b & 31]).join('');
  return `KW-${part()}-${part()}`;
}

function safe(value: bigint | number): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError('amount out of range');
  }
  return n;
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
  ) {}

  async place(
    userId: string,
    input: CheckoutInput,
  ): Promise<{ order: OrderView; replayed: boolean }> {
    try {
      return await runAsActor(this.prisma.client, userId, (tx) =>
        this.run(tx, userId, input),
      );
    } catch (error) {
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
    const rows = await tx.$queryRaw<{ id: string; method: string }[]>`
      SELECT o.id, v.delivery_method::text AS method
        FROM app.orders o
        JOIN app.order_versions v ON v.order_id = o.id AND v.version_number = 1
       WHERE o.user_id = ${userId}::uuid AND o.checkout_key = ${input.key}`;
    if (rows.length === 0) {
      return null;
    }
    if (rows[0].method !== input.method) {
      throw conflict('checkout_key_conflict');
    }
    return { order: await this.view(tx, rows[0].id), replayed: true };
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
    const phone = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM app.user_phones
       WHERE user_id = ${userId}::uuid AND verified_at IS NOT NULL AND removed_at IS NULL
       ORDER BY verified_at DESC LIMIT 1`;
    if (phone.length === 0) {
      throw new ForbiddenException({ error: 'phone_not_verified' });
    }
    const lines = await this.lines(tx, cart[0]?.id ?? null);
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
      details: { deliveryMethod: input.method, lines: lines.length },
    });
    return { order: await this.view(tx, orderId), replayed: false };
  }

  private async lines(tx: Tx, cart: string | null): Promise<Line[]> {
    const wanted =
      cart === null
        ? []
        : await tx.$queryRaw<{ variant_id: string }[]>`
            SELECT variant_id FROM app.cart_items WHERE cart_id = ${cart}::uuid`;
    if (wanted.length === 0) {
      throw conflict('cart_empty');
    }
    const rows = await tx.$queryRaw<
      {
        variantId: string;
        quantity: number;
        sku: string;
        nameAr: string;
        nameEn: string;
        priceId: string;
        amount: bigint;
      }[]
    >(
      Prisma.sql`WITH RECURSIVE ${LIVE_CATEGORIES}
        SELECT ci.variant_id AS "variantId", ci.quantity, v.sku, p.name_ar AS "nameAr", p.name_en AS "nameEn",
               pr.id AS "priceId", pr.amount_fils AS amount
          FROM app.cart_items ci
          JOIN app.product_variants v ON v.id = ci.variant_id AND v.status = 'ACTIVE'
          JOIN app.products p ON p.id = v.product_id AND p.status = 'ACTIVE'
          JOIN live_categories lc ON lc.id = p.category_id
          CROSS JOIN LATERAL (
            SELECT id, amount_fils FROM app.variant_prices
             WHERE variant_id = v.id AND currency = 'KWD' AND valid_from <= clock_timestamp()
             ORDER BY valid_from DESC LIMIT 1) pr
         WHERE ci.cart_id = ${cart}::uuid
         ORDER BY ci.created_at, ci.id`,
    );
    if (
      rows.length !== wanted.length ||
      rows.some((r) => r.quantity < 1 || r.quantity > CART.lineMax)
    ) {
      throw conflict('unavailable');
    }
    return rows;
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
        INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils, consented_at)
        VALUES (${orderId}::uuid, 1, 'PICKUP', ${total}, now())`;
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
      INSERT INTO app.order_versions (order_id, version_number, delivery_method, address_ciphertext, address_key_version, delivery_fee_notice_version, products_total_fils, consented_at)
      VALUES (${orderId}::uuid, 1, 'DELIVERY', ${new Uint8Array(sealed.ciphertext)}, ${sealed.keyVersion}, ${input.feeNotice}, ${total}, now())`;
  }

  async view(tx: Tx, orderId: string): Promise<OrderView> {
    const head = await tx.$queryRaw<
      {
        reference: string;
        status: string;
        communication: string;
        payment: string;
        fulfillment: string;
        method: string;
        total: bigint;
        currency: string;
        versionId: string;
        createdAt: Date;
      }[]
    >`
      SELECT o.reference, o.status::text AS status, o.communication_status::text AS communication,
             o.payment_status::text AS payment, o.fulfillment_status::text AS fulfillment,
             v.delivery_method::text AS method, v.products_total_fils AS total, v.currency,
             v.id AS "versionId", o.created_at AS "createdAt"
        FROM app.orders o
        JOIN app.order_versions v ON v.order_id = o.id
       WHERE o.id = ${orderId}::uuid
       ORDER BY v.version_number DESC LIMIT 1`;
    const items = await tx.$queryRaw<
      {
        variantId: string;
        sku: string;
        nameAr: string;
        nameEn: string;
        quantity: number;
        unit: bigint;
        line: bigint;
      }[]
    >`
      SELECT variant_id AS "variantId", sku, name_ar AS "nameAr", name_en AS "nameEn", quantity,
             unit_price_fils AS unit, line_total_fils AS line
        FROM app.order_items WHERE version_id = ${head[0].versionId}::uuid ORDER BY id`;
    const holds = await tx.$queryRaw<{ until: Date | null }[]>`
      SELECT min(r.expires_at) AS until
        FROM app.stock_reservations r
        JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
       WHERE a.order_id = ${orderId}::uuid AND r.status IN ('ACTIVE', 'EXTENDED')`;
    const h = head[0];
    return {
      reference: h.reference,
      status: h.status,
      communicationStatus: h.communication,
      paymentStatus: h.payment,
      fulfillmentStatus: h.fulfillment,
      deliveryMethod: h.method,
      productsTotalFils: safe(h.total),
      currency: h.currency,
      items: items.map((i) => ({
        variantId: i.variantId,
        sku: i.sku,
        nameAr: i.nameAr,
        nameEn: i.nameEn,
        quantity: i.quantity,
        unitPriceFils: safe(i.unit),
        lineTotalFils: safe(i.line),
      })),
      holdsUntil: holds[0]?.until?.toISOString() ?? null,
      createdAt: h.createdAt.toISOString(),
    };
  }
}
