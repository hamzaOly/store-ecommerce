import { World, type Placed } from './stage7-world.js';

type Json = {
  reason?: string;
  payment?: { paymentStatus: string; handedToSales: boolean };
};

describe('payment after the hold was released (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('latewallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const expiry = async (p: Placed) =>
    (
      await w.db.query<{ at: Date }>(
        `SELECT max(r.expires_at) AS at FROM app.stock_reservations r
           JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
          WHERE a.order_id = $1`,
        [p.id],
      )
    ).rows[0].at;
  const release = async (...orders: Placed[]) => {
    const at = Math.max(...(await Promise.all(orders.map(expiry))).map(Number));
    await w.sweeper.releaseDue(new Date(at + 1000));
  };
  const active = (p: Placed) =>
    w.count(
      `SELECT count(*) AS n FROM app.fulfillment_allocations WHERE order_id = $1 AND state = 'ACTIVE'`,
      [p.id],
    );
  const holding = (p: Placed) =>
    w.count(
      `SELECT count(*) AS n FROM app.stock_reservations r JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
        WHERE a.order_id = $1 AND r.status IN ('ACTIVE', 'EXTENDED')`,
      [p.id],
    );
  const handoffs = (p: Placed) =>
    w.count(
      'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
      [p.id],
    );
  const state = async (p: Placed) =>
    (
      await w.db.query<{ status: string; payment: string }>(
        'SELECT status::text AS status, payment_status::text AS payment FROM app.orders WHERE id = $1',
        [p.id],
      )
    ).rows[0];
  const audits = (p: Placed, action: string) =>
    w.count(
      'SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = $2',
      [p.id, action],
    );

  it('takes the stock again when stock is free and then reaches Sales', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await release(p);
    expect(await active(p)).toBe(0);
    expect(await w.reserved(p.inventory ?? '')).toBe(0);
    const res = await w.credit(p, wallet, 1200).expect(201);
    expect((res.body as Json).payment?.paymentStatus).toBe('PAID_VERIFIED');
    expect(await active(p)).toBeGreaterThan(0);
    expect(await holding(p)).toBeGreaterThan(0);
    expect(await w.reserved(p.inventory ?? '')).toBe(2);
    expect(await handoffs(p)).toBe(1);
    expect(await audits(p, 'stock.retaken')).toBe(1);
    const again = await w.sweeper.releaseDue(
      new Date(Date.now() + 48 * 3_600_000),
    );
    expect(again.map((r) => r.orderId)).not.toContain(p.id);
    expect(await w.reserved(p.inventory ?? '')).toBe(2);
  });

  it('cancels the order and marks a refund when the stock is gone', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE', onHand: 2 });
    await release(p);
    await w.db.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'ADJUSTMENT', -2, 0, $3)`,
      [p.inventory, `late-${w.t}-${p.id}`, w.admin],
    );
    const res = await w.credit(p, wallet, 1200).expect(201);
    expect((res.body as Json).payment?.paymentStatus).toBe('REFUND_DUE');
    expect((res.body as Json).payment?.handedToSales).toBe(false);
    expect(await state(p)).toEqual({
      status: 'CANCELLED',
      payment: 'REFUND_DUE',
    });
    expect(await active(p)).toBe(0);
    expect(await handoffs(p)).toBe(0);
    expect(await audits(p, 'stock.retaken')).toBe(0);
    expect(await audits(p, 'order.cancel')).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'order.cancel' AND details->>'reason' = 'STOCK_UNAVAILABLE'`,
        [p.id],
      ),
    ).toBe(1);
    expect(await w.reserved(p.inventory ?? '')).toBe(0);
  });

  it('cancels the order when the item can no longer be sold', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await release(p);
    await w.db.query(
      `UPDATE app.product_variants SET status = 'ARCHIVED', updated_at = now() WHERE id = $1`,
      [p.variant.id],
    );
    const res = await w.credit(p, wallet, 600).expect(201);
    expect((res.body as Json).payment?.paymentStatus).toBe('REFUND_DUE');
    expect(await state(p)).toEqual({
      status: 'CANCELLED',
      payment: 'REFUND_DUE',
    });
    expect(await handoffs(p)).toBe(0);
  });

  it('keeps stock and payment consistent when the sweep and the verification run together', async () => {
    const orders: Awaited<ReturnType<typeof w.order>>[] = [];
    for (let i = 0; i < 5; i += 1) {
      orders.push(await w.order(2, { mode: 'WAREHOUSE' }));
    }
    const at = Math.max(...(await Promise.all(orders.map(expiry))).map(Number));
    const results = await Promise.all(
      orders.flatMap((p) => [
        w.sweeper.releaseDue(new Date(at + 1000)),
        w.credit(p, wallet, 1200),
      ]),
    );
    const credits = results.filter((r) => 'status' in r);
    for (const r of credits) {
      expect((r as { status: number }).status).toBe(201);
    }
    for (const p of orders) {
      expect((await state(p)).payment).toBe('PAID_VERIFIED');
      expect(await active(p)).toBeGreaterThan(0);
      expect(await holding(p)).toBeGreaterThan(0);
      expect(await w.reserved(p.inventory ?? '')).toBe(2);
      expect(await handoffs(p)).toBe(1);
    }
  });

  it('gives the last piece to one of two late payments', async () => {
    const a = await w.order(1, { mode: 'WAREHOUSE', onHand: 2 });
    const b = await w.order(1, { variant: a.variant });
    await release(a, b);
    await w.db.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'ADJUSTMENT', -1, 0, $3)`,
      [a.inventory, `late-${w.t}-${a.id}`, w.admin],
    );
    const [x, y] = await Promise.all([
      w.credit(a, wallet, 600),
      w.credit(b, wallet, 600),
    ]);
    expect([x.status, y.status]).toEqual([201, 201]);
    const states = [await state(a), await state(b)];
    expect(states.map((s) => s.payment).sort()).toEqual([
      'PAID_VERIFIED',
      'REFUND_DUE',
    ]);
    expect(await w.reserved(a.inventory ?? '')).toBe(1);
    expect((await handoffs(a)) + (await handoffs(b))).toBe(1);
    for (const p of [a, b]) {
      const s = await state(p);
      expect(await active(p)).toBe(s.payment === 'PAID_VERIFIED' ? 1 : 0);
    }
  });

  it('keeps a supplier order whole and does not take stock twice', async () => {
    const s = await w.order(2);
    const res = await w.credit(s, wallet, 1200).expect(201);
    expect((res.body as Json).payment?.paymentStatus).toBe('PAID_VERIFIED');
    expect(await active(s)).toBe(1);
    expect(await audits(s, 'stock.retaken')).toBe(0);
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await release(p);
    await w.credit(p, wallet, 200).expect(201);
    expect((await state(p)).payment).toBe('UNDERPAID');
    expect(await active(p)).toBe(0);
    await w.credit(p, wallet, 400).expect(201);
    expect((await state(p)).payment).toBe('PAID_VERIFIED');
    expect(await active(p)).toBe(1);
    expect(await w.reserved(p.inventory ?? '')).toBe(1);
    await w.credit(p, wallet, 50).expect(201);
    expect((await state(p)).payment).toBe('OVERPAID');
    expect(await active(p)).toBe(1);
    expect(await w.reserved(p.inventory ?? '')).toBe(1);
    expect(await audits(p, 'stock.retaken')).toBe(1);
    expect(await handoffs(p)).toBe(1);
  });

  it('never revives an order that was cancelled before the money arrived', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    const res = await w.credit(p, wallet, 600).expect(201);
    expect((res.body as Json).payment?.paymentStatus).toBe('REFUND_DUE');
    expect(await state(p)).toEqual({
      status: 'CANCELLED',
      payment: 'REFUND_DUE',
    });
    expect(await active(p)).toBe(0);
    expect(await handoffs(p)).toBe(0);
    expect(await audits(p, 'stock.retaken')).toBe(0);
  });
});
