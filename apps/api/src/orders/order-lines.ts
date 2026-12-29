import { conflict } from '../admin/errors.js';
import { CART } from '../cart/cart.service.js';
import { LIVE_CATEGORIES } from '../catalog/catalog.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../money/currency.js';

type Tx = Prisma.TransactionClient;

export type WantedLine = { variantId: string; quantity: number };

export type PricedLine = {
  variantId: string;
  quantity: number;
  sku: string;
  nameAr: string;
  nameEn: string;
  priceId: string;
  amount: bigint;
};

export async function priceLines(
  tx: Tx,
  wanted: WantedLine[],
  currency: Currency,
): Promise<PricedLine[]> {
  const ids = wanted.map((w) => w.variantId);
  const quantities = wanted.map((w) => w.quantity);
  const rows = await tx.$queryRaw<PricedLine[]>(
    Prisma.sql`WITH RECURSIVE ${LIVE_CATEGORIES}
      SELECT w.variant_id AS "variantId", w.quantity, v.sku, p.name_ar AS "nameAr", p.name_en AS "nameEn",
             pr.id AS "priceId", pr.amount_fils AS amount
        FROM unnest(${ids}::uuid[], ${quantities}::int[]) WITH ORDINALITY AS w(variant_id, quantity, position)
        JOIN app.product_variants v ON v.id = w.variant_id AND v.status = 'ACTIVE'
        JOIN app.products p ON p.id = v.product_id AND p.status = 'ACTIVE'
        JOIN live_categories lc ON lc.id = p.category_id
        CROSS JOIN LATERAL (
          SELECT id, amount_fils FROM app.variant_prices
           WHERE variant_id = v.id AND currency = ${currency} AND valid_from <= clock_timestamp()
           ORDER BY valid_from DESC LIMIT 1) pr
       ORDER BY w.position`,
  );
  if (
    rows.length !== wanted.length ||
    rows.some((r) => r.quantity < 1 || r.quantity > CART.lineMax)
  ) {
    throw conflict('unavailable');
  }
  return rows;
}
