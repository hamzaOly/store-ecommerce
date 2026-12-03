import { World, type Placed } from './stage7-world.js';

type Json = {
  matched?: boolean;
  communicationStatus?: string;
  holds?: string;
  reason?: string;
  order?: { holds: string; communicationStatus: string };
  payment?: { paymentStatus: string };
};

describe('message mark after the hold was released (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('markwallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const mark = (p: Placed, phone = p.who.phone) =>
    w.post(
      `/staff/finance/orders/${p.reference}/message-receipt`,
      { senderPhone: phone },
      w.staff.finance,
    );
  const release = async (p: Placed) => {
    const at = await w.db.query<{ at: Date }>(
      `SELECT max(r.expires_at) AS at FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id WHERE a.order_id = $1`,
      [p.id],
    );
    await w.sweeper.releaseDue(new Date(at.rows[0].at.getTime() + 1000));
  };
  const reservations = (p: Placed) =>
    w.count(
      `SELECT count(*) AS n FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
        WHERE a.order_id = $1 AND r.status IN ('ACTIVE', 'EXTENDED')`,
      [p.id],
    );
  const state = async (p: Placed) =>
    (
      await w.db.query<{ status: string; payment: string; comm: string }>(
        `SELECT status::text AS status, payment_status::text AS payment, communication_status::text AS comm FROM app.orders WHERE id = $1`,
        [p.id],
      )
    ).rows[0];

  it('tells Finance the hold state when the mark comes in time', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    const res = await mark(p).expect(201);
    expect(res.body as Json).toEqual({
      matched: true,
      communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED',
      holds: 'ACTIVE',
    });
    await release(p);
    expect(await reservations(p)).toBe(1);
  });

  it('accepts a late mark, keeps the truth and takes no stock', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await release(p);
    expect(await w.reserved(p.inventory ?? '')).toBe(0);
    const res = await mark(p).expect(201);
    expect(res.body as Json).toEqual({
      matched: true,
      communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED',
      holds: 'RELEASED',
    });
    expect(await reservations(p)).toBe(0);
    expect(await w.reserved(p.inventory ?? '')).toBe(0);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'message_receipt'`,
        [p.id],
      ),
    ).toBe(1);
    const mine = await w
      .get(`/orders/${p.reference}`, p.who.cookie)
      .expect(200);
    expect((mine.body as Json).order?.holds).toBe('RELEASED');
    const instr = await w.post(
      `/staff/finance/orders/${p.reference}/instructions-sent`,
      { walletCode: wallet },
      w.staff.finance,
    );
    expect(instr.status).toBe(200);
    expect((instr.body as Json).holds).toBe('RELEASED');
  });

  it('takes the stock when the late payment completes, or refunds', async () => {
    const a = await w.order(1, { mode: 'WAREHOUSE' });
    await release(a);
    await mark(a).expect(201);
    const paid = await w.credit(a, wallet, 600).expect(201);
    expect((paid.body as Json).payment?.paymentStatus).toBe('PAID_VERIFIED');
    expect(await reservations(a)).toBe(1);
    expect(await w.reserved(a.inventory ?? '')).toBe(1);
    const b = await w.order(1, { mode: 'WAREHOUSE', onHand: 1 });
    await release(b);
    await mark(b).expect(201);
    await w.db.query(
      `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'ADJUSTMENT', -1, 0, $3)`,
      [b.inventory, `mark-${w.t}-${b.id}`, w.admin],
    );
    const short = await w.credit(b, wallet, 600).expect(201);
    expect((short.body as Json).payment?.paymentStatus).toBe('REFUND_DUE');
    expect(await state(b)).toEqual({
      status: 'CANCELLED',
      payment: 'REFUND_DUE',
      comm: 'MESSAGE_MANUALLY_CONFIRMED',
    });
  });

  it('refuses a second matching mark and a mark on a closed order', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await release(p);
    await mark(p).expect(201);
    const again = await mark(p);
    expect(again.status).toBe(409);
    expect((again.body as Json).reason).toBe('already_confirmed');
    const q = await w.order(1, { mode: 'WAREHOUSE' });
    await w
      .post(
        `/staff/finance/orders/${q.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    const closed = await mark(q);
    expect(closed.status).toBe(409);
    expect((closed.body as Json).reason).toBe('order_closed');
  });

  it('records a mark from another phone without confirming the order', async () => {
    const p = await w.order(1, { mode: 'WAREHOUSE' });
    await release(p);
    const other = await w.customer();
    const res = await mark(p, other.phone).expect(201);
    expect((res.body as Json).matched).toBe(false);
    expect((res.body as Json).holds).toBe('RELEASED');
    expect((await state(p)).comm).not.toBe('MESSAGE_MANUALLY_CONFIRMED');
  });
  it('reports no holds for an order that never held stock', async () => {
    const p = await w.order(1);
    const res = await mark(p).expect(201);
    expect((res.body as Json).holds).toBe('NONE');
  });
});
