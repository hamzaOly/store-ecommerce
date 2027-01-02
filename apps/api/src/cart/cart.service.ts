import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { LIVE_CATEGORIES, variantView } from '../catalog/catalog.service.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_CURRENCY, type Currency } from '../money/currency.js';

export const CART = {
  lineMax: 10,
  linesMax: 50,
  anonymousDays: 30,
  cookie: '__Host-store_cart',
} as const;

export type CartOwner = { userId: string } | { token: string | undefined };

export type CartLine = {
  variantId: string;
  productSlug: string;
  nameAr: string;
  nameEn: string;
  attributes: Record<string, unknown>;
  quantity: number;
  unitPriceFils: number | null;
  lineTotalFils: number | null;
  purchasable: boolean;
};

export type CartView = {
  currency: Currency;
  lines: CartLine[];
  subtotalFils: number;
  itemCount: number;
};

export class VariantUnavailableError extends Error {}
export class QuantityUnavailableError extends Error {}
export class CartFullError extends Error {}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function cartHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

function safe(value: bigint | number): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError('amount out of range');
  }
  return n;
}

type Tx = Prisma.TransactionClient;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async view(owner: CartOwner, currency: Currency): Promise<CartView> {
    return runAsActor(this.prisma.client, actor(owner), async (tx) => {
      const cart = await this.find(tx, owner, false);
      return cart === null ? empty(currency) : this.lines(tx, cart, currency);
    });
  }

  async setQuantity(
    owner: CartOwner,
    variantId: string,
    quantity: number,
    currency: Currency,
  ): Promise<{ view: CartView; issuedToken: string | null }> {
    return runAsActor(this.prisma.client, actor(owner), async (tx) => {
      let cart = await this.find(tx, owner, true);
      if (quantity === 0) {
        if (cart !== null) {
          await tx.$executeRaw`DELETE FROM app.cart_items WHERE cart_id = ${cart}::uuid AND variant_id = ${variantId}::uuid`;
          await this.touch(tx, cart, owner);
          return {
            view: await this.lines(tx, cart, currency),
            issuedToken: null,
          };
        }
        return { view: empty(currency), issuedToken: null };
      }
      const cap = await this.capacity(tx, variantId, currency);
      if (cap === null) {
        throw new VariantUnavailableError();
      }
      if (quantity > cap) {
        throw new QuantityUnavailableError();
      }
      let issuedToken: string | null = null;
      if (cart === null) {
        const created = await this.create(tx, owner);
        cart = created.id;
        issuedToken = created.token;
      }
      const present = await tx.$queryRaw<{ n: number; has: boolean }[]>`
        SELECT count(*)::int AS n, bool_or(variant_id = ${variantId}::uuid) AS has
          FROM app.cart_items WHERE cart_id = ${cart}::uuid`;
      if (!present[0]?.has && (present[0]?.n ?? 0) >= CART.linesMax) {
        throw new CartFullError();
      }
      await tx.$executeRaw`
        INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at)
        VALUES (${cart}::uuid, ${variantId}::uuid, ${quantity}::int, clock_timestamp())
        ON CONFLICT (cart_id, variant_id)
        DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = EXCLUDED.updated_at`;
      await this.touch(tx, cart, owner);
      return { view: await this.lines(tx, cart, currency), issuedToken };
    });
  }

  async merge(userId: string, token: string): Promise<void> {
    if (!TOKEN.test(token)) {
      return;
    }
    await runAsActor(this.prisma.client, userId, async (tx) => {
      const anonymous = await this.find(tx, { token }, true);
      if (anonymous === null) {
        return;
      }
      const target =
        (await this.find(tx, { userId }, true)) ??
        (await this.create(tx, { userId })).id;
      const incoming = await tx.$queryRaw<
        { variant_id: string; quantity: number }[]
      >`SELECT variant_id, quantity FROM app.cart_items WHERE cart_id = ${anonymous}::uuid ORDER BY created_at, id`;
      for (const line of incoming) {
        const cap = await this.capacity(tx, line.variant_id, DEFAULT_CURRENCY);
        if (cap === null || cap <= 0) {
          continue;
        }
        const current = await tx.$queryRaw<{ quantity: number }[]>`
          SELECT quantity FROM app.cart_items WHERE cart_id = ${target}::uuid AND variant_id = ${line.variant_id}::uuid`;
        if (current.length === 0) {
          const count = await tx.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n FROM app.cart_items WHERE cart_id = ${target}::uuid`;
          if ((count[0]?.n ?? 0) >= CART.linesMax) {
            continue;
          }
        }
        const quantity = Math.min(
          cap,
          (current[0]?.quantity ?? 0) + line.quantity,
        );
        await tx.$executeRaw`
          INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at)
          VALUES (${target}::uuid, ${line.variant_id}::uuid, ${quantity}::int, clock_timestamp())
          ON CONFLICT (cart_id, variant_id)
          DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = EXCLUDED.updated_at`;
      }
      await tx.$executeRaw`DELETE FROM app.carts WHERE id = ${anonymous}::uuid`;
      await this.touch(tx, target, { userId });
    });
  }

  private async find(
    tx: Tx,
    owner: CartOwner,
    lock: boolean,
  ): Promise<string | null> {
    if ('userId' in owner) {
      const rows = lock
        ? await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM app.carts WHERE user_id = ${owner.userId}::uuid FOR UPDATE`
        : await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM app.carts WHERE user_id = ${owner.userId}::uuid`;
      return rows[0]?.id ?? null;
    }
    if (owner.token === undefined || !TOKEN.test(owner.token)) {
      return null;
    }
    const hash = new Uint8Array(cartHash(owner.token));
    const rows = lock
      ? await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.carts WHERE capability_hash = ${hash} AND expires_at > clock_timestamp() FOR UPDATE`
      : await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.carts WHERE capability_hash = ${hash} AND expires_at > clock_timestamp()`;
    return rows[0]?.id ?? null;
  }

  private async create(
    tx: Tx,
    owner: CartOwner,
  ): Promise<{ id: string; token: string | null }> {
    if ('userId' in owner) {
      await tx.$executeRaw`
        INSERT INTO app.carts (user_id, updated_at) VALUES (${owner.userId}::uuid, clock_timestamp())
        ON CONFLICT (user_id) DO NOTHING`;
      const id = await this.find(tx, owner, true);
      if (id === null) {
        throw new Error('cart not created');
      }
      return { id, token: null };
    }
    const token = randomBytes(32).toString('base64url');
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO app.carts (capability_hash, expires_at, updated_at)
      VALUES (${new Uint8Array(cartHash(token))}, clock_timestamp() + ${CART.anonymousDays}::int * interval '1 day', clock_timestamp())
      RETURNING id`;
    return { id: rows[0]!.id, token };
  }

  private async touch(tx: Tx, cart: string, owner: CartOwner): Promise<void> {
    if ('userId' in owner) {
      await tx.$executeRaw`UPDATE app.carts SET updated_at = clock_timestamp() WHERE id = ${cart}::uuid`;
    } else {
      await tx.$executeRaw`
        UPDATE app.carts SET updated_at = clock_timestamp(),
               expires_at = clock_timestamp() + ${CART.anonymousDays}::int * interval '1 day'
         WHERE id = ${cart}::uuid`;
    }
  }

  private async capacity(
    tx: Tx,
    variantId: string,
    currency: Currency,
  ): Promise<number | null> {
    const rows = await tx.$queryRaw<{ mode: string; free: bigint }[]>`
      WITH RECURSIVE ${LIVE_CATEGORIES}, ${variantView(currency)}
      SELECT v.fulfillment_mode::text AS mode,
             coalesce((
               SELECT sum(i.on_hand - i.reserved) FROM app.inventory i
                 JOIN app.inventory_locations l ON l.id = i.location_id
                 JOIN app.warehouses w ON w.id = l.warehouse_id
                WHERE i.variant_id = v.id AND l.status = 'ACTIVE' AND w.status = 'ACTIVE'
             ), 0) AS free
        FROM variant_view vv
        JOIN app.product_variants v ON v.id = vv.id
        JOIN app.products p ON p.id = v.product_id
        JOIN live_categories lc ON lc.id = p.category_id
       WHERE vv.id = ${variantId}::uuid AND vv.available AND p.status = 'ACTIVE'`;
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    return row.mode === 'WAREHOUSE'
      ? Math.min(CART.lineMax, safe(row.free))
      : CART.lineMax;
  }

  private async lines(
    tx: Tx,
    cart: string,
    currency: Currency,
  ): Promise<CartView> {
    const rows = await tx.$queryRaw<
      {
        variant_id: string;
        quantity: number;
        slug: string;
        name_ar: string;
        name_en: string;
        attributes: Record<string, unknown>;
        amount_fils: bigint | null;
        purchasable: boolean;
      }[]
    >`
      WITH RECURSIVE ${LIVE_CATEGORIES}, ${variantView(currency)}
      SELECT ci.variant_id, ci.quantity, p.slug, p.name_ar, p.name_en, v.attributes,
             vv.amount_fils,
             coalesce(vv.available, false) AND p.status = 'ACTIVE' AND lc.id IS NOT NULL AS purchasable
        FROM app.cart_items ci
        JOIN app.product_variants v ON v.id = ci.variant_id
        JOIN app.products p ON p.id = v.product_id
        LEFT JOIN variant_view vv ON vv.id = v.id
        LEFT JOIN live_categories lc ON lc.id = p.category_id
       WHERE ci.cart_id = ${cart}::uuid
       ORDER BY ci.created_at, ci.id`;
    const lines = rows.map((r): CartLine => {
      const unit =
        r.purchasable && r.amount_fils !== null ? safe(r.amount_fils) : null;
      return {
        variantId: r.variant_id,
        productSlug: r.slug,
        nameAr: r.name_ar,
        nameEn: r.name_en,
        attributes: r.attributes,
        quantity: r.quantity,
        unitPriceFils: unit,
        lineTotalFils: unit === null ? null : safe(unit * r.quantity),
        purchasable: unit !== null,
      };
    });
    return {
      currency,
      lines,
      subtotalFils: lines.reduce((sum, l) => sum + (l.lineTotalFils ?? 0), 0),
      itemCount: lines.reduce(
        (sum, l) => sum + (l.purchasable ? l.quantity : 0),
        0,
      ),
    };
  }
}

function actor(owner: CartOwner): string | null {
  return 'userId' in owner ? owner.userId : null;
}

function empty(currency: Currency): CartView {
  return { currency, lines: [], subtotalFils: 0, itemCount: 0 };
}
