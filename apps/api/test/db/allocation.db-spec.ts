import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { DatabaseModule } from '../../src/database/database.module.js';
import { runAsActor } from '../../src/database/actor-context.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import {
  AllocationError,
  allocateOrder,
  type AllocationReason,
} from '../../src/orders/allocation.js';

const tag = (): string => randomBytes(4).toString('hex');
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

function reference(): string {
  const part = (): string =>
    Array.from(randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `KW-${part()}-${part()}`;
}

describe('order allocation and holds (db)', () => {
  let migrator: pg.Client;
  let prisma: PrismaService;
  let admin = '';
  let policy = '';
  let product = '';
  const t = tag();

  const one = async (sql: string, params: unknown[] = []) =>
    (await migrator.query<{ id: string }>(sql, params)).rows[0].id;

  const num = async (sql: string, params: unknown[] = []) =>
    Number((await migrator.query<{ n: string }>(sql, params)).rows[0].n);

  beforeAll(async () => {
    migrator = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_migrator',
      password: readFileSync(
        '/run/secrets/pg_migrator_password',
        'utf8',
      ).trim(),
    });
    await migrator.connect();
    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    admin = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await migrator.query(`SELECT set_config('app.actor_id', $1, false)`, [
      admin,
    ]);
    policy = await one(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1000 + floor(random() * 100000)::int FROM app.order_policies), 60, 30, 2, 50, now() - interval '1 minute', $1) RETURNING id`,
      [admin],
    );
    const category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`alloc-c-${t}`],
    );
    product = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', 'ARCHIVED', now()) RETURNING id`,
      [category, `alloc-p-${t}`],
    );
  });

  afterAll(async () => {
    await prisma.client.$disconnect();
    await migrator.end();
  });

  const variant = async (mode = 'WAREHOUSE') => {
    const sku = `AL-${tag().toUpperCase()}`;
    const id = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, now()) RETURNING id`,
      [product, sku, mode],
    );
    const price = await one(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, valid_from, created_by) VALUES ($1, 1500, now(), $2) RETURNING id`,
      [id, admin],
    );
    return { id, sku, price };
  };

  const place = async (variantId: string, onHand: number, active = true) => {
    const warehouse = await one(
      `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'synthetic', '+10000000', 'w@example.invalid', $2::app.operational_status, now()) RETURNING id`,
      [`AW-${tag().toUpperCase()}`, active ? 'ACTIVE' : 'INACTIVE'],
    );
    const location = await one(
      `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
      [warehouse],
    );
    return stockAt(variantId, location, onHand, warehouse);
  };

  const stockAt = async (
    variantId: string,
    location: string,
    onHand: number,
    warehouse = '',
  ) => {
    const inventory = await one(
      `INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id`,
      [variantId, location],
    );
    if (onHand > 0) {
      await migrator.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
        [inventory, `al-${tag()}`, onHand, admin],
      );
    }
    return { warehouse, location, inventory };
  };

  const offer = async (
    variantId: string,
    costFils: number,
    options: { min?: number; max?: number | null; stale?: boolean } = {},
  ) => {
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`AS-${tag()}`],
    );
    const id = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, max_quantity, active, updated_at) VALUES ($1, $2, $3, 1, $4, $5, true, now()) RETURNING id`,
      [
        supplier,
        variantId,
        `X-${tag()}`,
        options.min ?? 1,
        options.max ?? null,
      ],
    );
    const until = options.stale ? '-1 second' : '1 hour';
    await migrator.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by)
       VALUES ($1, 'AVAILABLE', NULL, now() - interval '2 seconds', now() + $2::interval, $3, $4)`,
      [id, until, `ak-${tag()}`, admin],
    );
    await migrator.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by)
       VALUES ($1, $2, 'KWD', now() - interval '2 seconds', now() + interval '1 hour', $3)`,
      [id, costFils, admin],
    );
    return { id, supplier };
  };

  const order = async (
    lines: { id: string; sku: string; price: string; quantity: number }[],
  ) => {
    const customer = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'en', now()) RETURNING id`,
    );
    const phone = await one(
      `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, 1, now()) RETURNING id`,
      [customer, randomBytes(40), randomBytes(32)],
    );
    await migrator.query('BEGIN');
    const orderId = await one(
      `INSERT INTO app.orders (reference, user_id, phone_id, phone_blind_index, checkout_key, policy_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id`,
      [reference(), customer, phone, Buffer.alloc(32), tag(), policy],
    );
    const total = lines.reduce((s, l) => s + l.quantity * 1500, 0);
    const version = await one(
      `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils) VALUES ($1, 1, 'PICKUP', $2) RETURNING id`,
      [orderId, total],
    );
    for (const l of lines) {
      await migrator.query(
        `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', $5, 1500, $6)`,
        [version, l.id, l.price, l.sku, l.quantity, l.quantity * 1500],
      );
    }
    await migrator.query('COMMIT');
    return { orderId, customer };
  };

  const run = (customer: string, orderId: string) =>
    runAsActor(prisma.client, customer, (tx) => allocateOrder(tx, orderId));

  const refused = async (
    customer: string,
    orderId: string,
    reason: AllocationReason,
  ) => {
    const error = await run(customer, orderId).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AllocationError);
    expect((error as AllocationError).reason).toBe(reason);
    return error as AllocationError;
  };

  const balance = async (inventory: string) =>
    (
      await migrator.query<{ on_hand: number; reserved: number }>(
        'SELECT on_hand, reserved FROM app.inventory WHERE id = $1',
        [inventory],
      )
    ).rows[0];

  const count = (table: string, orderId: string) =>
    num(`SELECT count(*) AS n FROM app.${table} WHERE order_id = $1`, [
      orderId,
    ]);

  it('holds stock at one location and records the reservation movement', async () => {
    const v = await variant();
    const s = await place(v.id, 5);
    const o = await order([{ ...v, quantity: 3 }]);
    const placed = await run(o.customer, o.orderId);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ source: 'WAREHOUSE', quantity: 3 });
    expect(await balance(s.inventory)).toEqual({ on_hand: 5, reserved: 3 });
    expect(await count('order_fulfillment_groups', o.orderId)).toBe(1);
    expect(
      await num(
        `SELECT count(*) AS n FROM app.stock_movements WHERE inventory_id = $1 AND reason = 'RESERVE' AND delta_reserved = 3`,
        [s.inventory],
      ),
    ).toBe(1);
    const hold = await migrator.query<{ status: string; expires_at: Date }>(
      'SELECT status::text, expires_at FROM app.stock_reservations WHERE id = $1',
      [placed[0].reservationId],
    );
    expect(hold.rows[0].status).toBe('ACTIVE');
    expect(hold.rows[0].expires_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('lets the last pieces go once: 5 available, 3 succeeds and 4 fails', async () => {
    const v = await variant();
    const s = await place(v.id, 5);
    const a = await order([{ ...v, quantity: 3 }]);
    const b = await order([{ ...v, quantity: 4 }]);
    await run(a.customer, a.orderId);
    const error = await refused(b.customer, b.orderId, 'insufficient_stock');
    expect(error.itemId).not.toBeNull();
    expect(await balance(s.inventory)).toEqual({ on_hand: 5, reserved: 3 });
    expect(await count('fulfillment_allocations', b.orderId)).toBe(0);
    expect(await count('order_fulfillment_groups', b.orderId)).toBe(0);
  });

  it('rolls the whole order back when a later line is short', async () => {
    const first = await variant();
    const second = await variant();
    const sa = await place(first.id, 10);
    const sb = await place(second.id, 1);
    const o = await order([
      { ...first, quantity: 2 },
      { ...second, quantity: 2 },
    ]);
    await refused(o.customer, o.orderId, 'insufficient_stock');
    expect(await balance(sa.inventory)).toEqual({ on_hand: 10, reserved: 0 });
    expect(await balance(sb.inventory)).toEqual({ on_hand: 1, reserved: 0 });
    expect(await count('fulfillment_allocations', o.orderId)).toBe(0);
  });

  it('prefers the location with the most free stock and splits only when needed', async () => {
    const v = await variant();
    const small = await place(v.id, 2);
    const big = await place(v.id, 6);
    const fits = await order([{ ...v, quantity: 4 }]);
    const one = await run(fits.customer, fits.orderId);
    expect(one).toHaveLength(1);
    expect(await balance(big.inventory)).toEqual({ on_hand: 6, reserved: 4 });
    expect(await balance(small.inventory)).toEqual({ on_hand: 2, reserved: 0 });
    const split = await order([{ ...v, quantity: 4 }]);
    const two = await run(split.customer, split.orderId);
    expect(two.map((p) => p.quantity).sort((a, b) => a - b)).toEqual([2, 2]);
    expect(await balance(big.inventory)).toEqual({ on_hand: 6, reserved: 6 });
    expect(await balance(small.inventory)).toEqual({ on_hand: 2, reserved: 2 });
    expect(await count('order_fulfillment_groups', split.orderId)).toBe(2);
  });

  it('groups allocations by source and never reserves supplier stock', async () => {
    const v = await variant('DROPSHIPPING');
    const o1 = await offer(v.id, 700);
    const o = await order([{ ...v, quantity: 4 }]);
    const placed = await run(o.customer, o.orderId);
    expect(placed).toEqual([
      expect.objectContaining({
        source: 'SUPPLIER',
        quantity: 4,
        reservationId: null,
      }),
    ]);
    const group = await migrator.query<{
      source_type: string;
      supplier_id: string;
    }>(
      'SELECT source_type::text, supplier_id FROM app.order_fulfillment_groups WHERE order_id = $1',
      [o.orderId],
    );
    expect(group.rows).toEqual([
      { source_type: 'SUPPLIER', supplier_id: o1.supplier },
    ]);
    expect(
      await num(
        'SELECT count(*) AS n FROM app.stock_reservations r JOIN app.fulfillment_allocations a ON a.id = r.allocation_id WHERE a.order_id = $1',
        [o.orderId],
      ),
    ).toBe(0);
  });

  it('takes warehouse stock first on a hybrid variant and the cheapest eligible offer for the rest', async () => {
    const v = await variant('HYBRID');
    const s = await place(v.id, 2);
    await place(v.id, 0);
    const dear = await offer(v.id, 900);
    const cheap = await offer(v.id, 600);
    const o = await order([{ ...v, quantity: 5 }]);
    const placed = await run(o.customer, o.orderId);
    expect(placed.map((p) => [p.source, p.quantity])).toEqual(
      expect.arrayContaining([
        ['WAREHOUSE', 2],
        ['SUPPLIER', 3],
      ]),
    );
    expect(await balance(s.inventory)).toEqual({ on_hand: 2, reserved: 2 });
    const used = await migrator.query<{ offer_id: string }>(
      `SELECT offer_id FROM app.fulfillment_allocations WHERE order_id = $1 AND source_type = 'SUPPLIER'`,
      [o.orderId],
    );
    expect(used.rows[0].offer_id).toBe(cheap.id);
    expect(used.rows[0].offer_id).not.toBe(dear.id);
  });

  it('skips stale offers and offers whose quantity limits do not fit', async () => {
    const v = await variant('DROPSHIPPING');
    await offer(v.id, 500, { stale: true });
    await offer(v.id, 600, { min: 10 });
    await offer(v.id, 650, { max: 2 });
    const o = await order([{ ...v, quantity: 4 }]);
    await refused(o.customer, o.orderId, 'insufficient_stock');
    const fits = await offer(v.id, 800, { min: 2, max: 8 });
    const again = await order([{ ...v, quantity: 4 }]);
    const placed = await run(again.customer, again.orderId);
    expect(placed).toHaveLength(1);
    const used = await migrator.query<{ offer_id: string }>(
      'SELECT offer_id FROM app.fulfillment_allocations WHERE order_id = $1',
      [again.orderId],
    );
    expect(used.rows[0].offer_id).toBe(fits.id);
  });

  it('never uses a supplier for a warehouse variant or stock for a dropshipping variant', async () => {
    const w = await variant('WAREHOUSE');
    const d = await variant('DROPSHIPPING');
    await offer(d.id, 400);
    const sw = await place(w.id, 1);
    const ow = await order([{ ...w, quantity: 2 }]);
    await refused(ow.customer, ow.orderId, 'insufficient_stock');
    expect(await balance(sw.inventory)).toEqual({ on_hand: 1, reserved: 0 });
    const od = await order([{ ...d, quantity: 1 }]);
    const placed = await run(od.customer, od.orderId);
    expect(placed[0].source).toBe('SUPPLIER');
  });

  it('ignores inactive warehouses and archived variants', async () => {
    const v = await variant();
    const inactive = await place(v.id, 9, false);
    const o = await order([{ ...v, quantity: 1 }]);
    await refused(o.customer, o.orderId, 'insufficient_stock');
    await migrator.query(
      `UPDATE app.warehouses SET status = 'ACTIVE' WHERE id = $1`,
      [inactive.warehouse],
    );
    await run(o.customer, o.orderId);
    expect(await balance(inactive.inventory)).toEqual({
      on_hand: 9,
      reserved: 1,
    });
    const live = await variant();
    await place(live.id, 3);
    const archived = await order([{ ...live, quantity: 1 }]);
    await migrator.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now() WHERE id = $1`,
      [live.id],
    );
    await refused(archived.customer, archived.orderId, 'variant_unavailable');
  });

  it('refuses a missing, closed or already allocated order', async () => {
    const v = await variant();
    await place(v.id, 5);
    const o = await order([{ ...v, quantity: 1 }]);
    await refused(
      o.customer,
      '00000000-0000-4000-8000-000000000000',
      'order_not_found',
    );
    await run(o.customer, o.orderId);
    await refused(o.customer, o.orderId, 'already_allocated');
    const closed = await order([{ ...v, quantity: 1 }]);
    await migrator.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
      [closed.orderId],
    );
    await refused(closed.customer, closed.orderId, 'order_not_open');
  });

  it('allocates the newest version of an order only', async () => {
    const first = await variant();
    const second = await variant();
    const sa = await place(first.id, 5);
    const sb = await place(second.id, 5);
    const o = await order([{ ...first, quantity: 2 }]);
    await migrator.query('BEGIN');
    const next = await one(
      `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils, consented_at) VALUES ($1, 2, 'PICKUP', 3000, now()) RETURNING id`,
      [o.orderId],
    );
    await migrator.query(
      `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils) VALUES ($1, $2, $3, $4, 'ar', 'en', 2, 1500, 3000)`,
      [next, second.id, second.price, second.sku],
    );
    await migrator.query('COMMIT');
    await run(o.customer, o.orderId);
    expect(await balance(sa.inventory)).toEqual({ on_hand: 5, reserved: 0 });
    expect(await balance(sb.inventory)).toEqual({ on_hand: 5, reserved: 2 });
  });

  it('keeps the stock lock function for the application role and an acting user only', async () => {
    const grants = await migrator.query<{ app: boolean; other: boolean }>(
      `SELECT has_function_privilege('store_app', 'app.lock_stock_for_allocation(uuid[])', 'EXECUTE') AS app,
              has_function_privilege('public', 'app.lock_stock_for_allocation(uuid[])', 'EXECUTE') AS other`,
    );
    expect(grants.rows[0]).toEqual({ app: true, other: false });
    await expect(
      prisma.client.$transaction(
        (tx) =>
          tx.$queryRaw`SELECT * FROM app.lock_stock_for_allocation(ARRAY[]::uuid[])`,
      ),
    ).rejects.toThrow(/app\.actor_id/);
  });

  it('never oversells under concurrent orders', async () => {
    const v = await variant();
    const s = await place(v.id, 5);
    const orders = await Promise.all(
      Array.from({ length: 9 }, () => order([{ ...v, quantity: 1 }])),
    );
    const results = await Promise.allSettled(
      orders.map((o) => run(o.customer, o.orderId)),
    );
    const won = results.filter((r) => r.status === 'fulfilled').length;
    expect(won).toBe(5);
    for (const r of results) {
      if (r.status === 'rejected') {
        expect((r.reason as AllocationError).reason).toBe('insufficient_stock');
      }
    }
    expect(await balance(s.inventory)).toEqual({ on_hand: 5, reserved: 5 });
    expect(
      await num(
        `SELECT coalesce(sum(quantity), 0) AS n FROM app.stock_reservations WHERE inventory_id = $1 AND status = 'ACTIVE'`,
        [s.inventory],
      ),
    ).toBe(5);
  });

  it('takes locks in a fixed order so opposite line orders do not deadlock', async () => {
    const a = await variant();
    const b = await variant();
    const sa = await place(a.id, 20);
    const sb = await place(b.id, 20);
    const orders = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        order(
          i % 2 === 0
            ? [
                { ...a, quantity: 1 },
                { ...b, quantity: 1 },
              ]
            : [
                { ...b, quantity: 1 },
                { ...a, quantity: 1 },
              ],
        ),
      ),
    );
    const results = await Promise.allSettled(
      orders.map((o) => run(o.customer, o.orderId)),
    );
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await balance(sa.inventory)).toEqual({ on_hand: 20, reserved: 10 });
    expect(await balance(sb.inventory)).toEqual({ on_hand: 20, reserved: 10 });
  });

  it('keeps every balance equal to its journal after all of the above', async () => {
    const rows = await migrator.query(
      'SELECT * FROM app.inventory_reconciliation()',
    );
    expect(rows.rows).toEqual([]);
  });
});
