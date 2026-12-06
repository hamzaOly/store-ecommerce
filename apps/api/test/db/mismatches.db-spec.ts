import { readFileSync } from 'node:fs';
import pg from 'pg';
import { World, type Placed } from './stage7-world.js';

type Json = {
  error?: string;
  reason?: string;
  replayed?: boolean;
  notifiedAt?: string;
  noticeDeadlineAt?: string;
  settlementDeadlineAt?: string | null;
  status?: string;
  paymentStatus?: string;
  receivedFils?: number;
  payment?: { paymentStatus: string };
  total?: number;
  items?: {
    reference: string;
    kind: string;
    outcome: string;
    requiredFils: number;
    receivedFils: number;
    differenceFils: number;
    credits: number;
    settlementDeadlineAt: string | null;
    windowElapsed: boolean;
    notice: { notifiedBy: string } | null;
  }[];
};

const HOUR = 3_600_000;

describe('payment mismatches and cancellation (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('mmwallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const notice = (p: Placed, as = 'finance') =>
    w.post(
      `/staff/finance/orders/${p.reference}/underpayment-notice`,
      {},
      w.staff[as],
    );
  const cancel = (
    p: Placed,
    reason: unknown,
    as = 'finance',
    cookie?: string,
  ) =>
    w.post(
      `/staff/finance/orders/${p.reference}/cancel`,
      { reason },
      cookie ?? w.staff[as],
    );
  const exceptions = (query = '', as = 'finance') =>
    w.get(`/staff/payment-exceptions${query}`, w.staff[as]);
  const everything = async (filter = '') => {
    const items: NonNullable<Json['items']> = [];
    for (let offset = 0; ; offset += 100) {
      const page = (
        await exceptions(`?${filter}limit=100&offset=${offset}`).expect(200)
      ).body as Json;
      items.push(...(page.items ?? []));
      if (offset + 100 >= (page.total ?? 0)) {
        return items;
      }
    }
  };
  const underpaid = async (paid = 500) => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    await w.credit(p, wallet, paid).expect(201);
    return p;
  };
  const ago = (p: Placed, ms: number) =>
    w.db.query(
      `UPDATE app.payment_mismatches SET created_at = now() - ($2::bigint * interval '1 millisecond') WHERE order_id = $1`,
      [p.id, ms],
    );
  const holding = (p: Placed) =>
    w.count(
      `SELECT count(*) AS n FROM app.stock_reservations r JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
        WHERE a.order_id = $1 AND r.status IN ('ACTIVE', 'EXTENDED')`,
      [p.id],
    );

  it('records the underpayment notice once and shows both deadlines', async () => {
    const p = await underpaid();
    const first = (await notice(p).expect(200)).body as Json;
    expect(first.replayed).toBe(false);
    const at = Date.parse(first.notifiedAt ?? '');
    expect(Date.parse(first.noticeDeadlineAt ?? '') - at).toBe(420 * 60_000);
    const mismatch = await w.db.query<{ at: Date }>(
      'SELECT min(created_at) AS at FROM app.payment_mismatches WHERE order_id = $1',
      [p.id],
    );
    expect(Date.parse(first.settlementDeadlineAt ?? '')).toBe(
      mismatch.rows[0].at.getTime() + 420 * 60_000,
    );
    const again = (await notice(p).expect(200)).body as Json;
    expect(again.replayed).toBe(true);
    expect(again.notifiedAt).toBe(first.notifiedAt);
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.underpayment_notices WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.underpayment_notice'`,
        [p.id],
      ),
    ).toBe(1);
    const paid = await w.order();
    await w.credit(paid, wallet, 1200).expect(201);
    expect(((await notice(paid).expect(409)).body as Json).reason).toBe(
      'not_underpaid',
    );
    const open = await w.order();
    expect(((await notice(open).expect(409)).body as Json).reason).toBe(
      'not_underpaid',
    );
    for (const as of ['owner', 'sales', 'keeper']) {
      await notice(p, as).expect(403);
    }
    await w
      .post(`/staff/finance/orders/${p.reference}/underpayment-notice`, {})
      .expect(401);
    await w
      .post(
        '/staff/finance/orders/KW-0000-0000/underpayment-notice',
        {},
        w.staff.finance,
      )
      .expect(404);
  });

  it('lists every mismatch once for the owner and Finance with the settlement window', async () => {
    const short = await underpaid(500);
    await notice(short).expect(200);
    const over = await w.order();
    await w.credit(over, wallet, 2000).expect(201);
    const settled = await underpaid(300);
    await w.credit(settled, wallet, 900).expect(201);
    const late = await underpaid(400);
    await ago(late, 8 * HOUR);
    await cancel(late, 'UNDERPAID_WINDOW').expect(200);
    const list = await everything();
    const find = (p: Placed) => list.filter((i) => i.reference === p.reference);
    expect(find(short)).toEqual([
      expect.objectContaining({
        kind: 'UNDERPAID',
        outcome: 'OPEN',
        requiredFils: 1200,
        receivedFils: 500,
        differenceFils: -700,
        credits: 1,
        windowElapsed: false,
      }),
    ]);
    expect(find(short)[0].settlementDeadlineAt).not.toBeNull();
    expect(find(short)[0].notice).toEqual({
      notifiedAt: expect.any(String) as unknown,
      notifiedBy: w.ids.finance,
    });
    expect(find(over)).toEqual([
      expect.objectContaining({
        kind: 'OVERPAID',
        outcome: 'EXCESS_PENDING',
        differenceFils: 800,
        settlementDeadlineAt: null,
        notice: null,
      }),
    ]);
    expect(find(settled)).toEqual([
      expect.objectContaining({
        kind: 'UNDERPAID',
        outcome: 'SETTLED',
        receivedFils: 1200,
        differenceFils: 0,
        credits: 2,
      }),
    ]);
    expect(find(late)).toEqual([
      expect.objectContaining({
        outcome: 'REFUND_DUE',
        receivedFils: 400,
        windowElapsed: false,
      }),
    ]);
    const open = await underpaid(100);
    await ago(open, 8 * HOUR);
    const elapsed = await everything('outcome=OPEN&');
    expect(
      elapsed.find((i) => i.reference === open.reference)?.windowElapsed,
    ).toBe(true);
    expect(elapsed.every((i) => i.outcome === 'OPEN')).toBe(true);
    const kinds = await everything('kind=OVERPAID&');
    expect(kinds.map((i) => i.reference)).toContain(over.reference);
    expect(kinds.every((i) => i.kind === 'OVERPAID')).toBe(true);
    const due = await everything('outcome=REFUND_DUE&');
    expect(due.map((i) => i.reference)).toContain(late.reference);
    const paged = (await exceptions('?limit=1').expect(200)).body as Json;
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBeGreaterThanOrEqual(4);
    const next = (await exceptions('?limit=1&offset=1').expect(200))
      .body as Json;
    expect(next.items?.[0].reference).not.toBe(paged.items?.[0].reference);
    await exceptions('?limit=100', 'owner').expect(200);
    for (const bad of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'kind=NOPE',
      'outcome=NOPE',
      'x=1',
      'limit=1234567',
    ]) {
      await exceptions(`?${bad}`).expect(400);
    }
    for (const as of ['sales', 'keeper']) {
      await exceptions('', as).expect(403);
    }
    await w.get('/staff/payment-exceptions').expect(401);
    const exact = await w.order();
    await w.credit(exact, wallet, 1200).expect(201);
    const all = await everything();
    expect(all.map((i) => i.reference)).not.toContain(exact.reference);
  });

  it('cancels an unpaid order, releases its holds and refuses paid or credited ones', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const inventory = p.inventory ?? '';
    expect(await w.reserved(inventory)).toBe(2);
    await w.confirmMessage(p);
    await w
      .post(
        `/staff/finance/orders/${p.reference}/claims`,
        { walletCode: wallet, customerReference: 'C1' },
        w.staff.finance,
      )
      .expect(201);
    const res = (await cancel(p, 'NOT_PAID').expect(200)).body as Json;
    expect(res).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'CUSTOMER_CLAIMED_TRANSFER',
      receivedFils: 0,
    });
    expect(await holding(p)).toBe(0);
    expect(await w.reserved(inventory)).toBe(0);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.stock_movements WHERE inventory_id = $1 AND reason = 'RELEASE'`,
        [inventory],
      ),
    ).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.fulfillment_allocations WHERE order_id = $1 AND state = 'CANCELLED'`,
        [p.id],
      ),
    ).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'order.cancel'`,
        [p.id],
      ),
    ).toBe(1);
    expect(
      ((await cancel(p, 'NOT_PAID').expect(409)).body as Json).reason,
    ).toBe('order_closed');
    const credited = await underpaid();
    expect(
      ((await cancel(credited, 'NOT_PAID').expect(409)).body as Json).reason,
    ).toBe('has_credits');
    const paid = await w.order();
    await w.credit(paid, wallet, 1200).expect(201);
    expect(
      ((await cancel(paid, 'NOT_PAID').expect(409)).body as Json).reason,
    ).toBe('paid_order');
    expect(
      ((await cancel(paid, 'UNDERPAID_WINDOW').expect(409)).body as Json)
        .reason,
    ).toBe('paid_order');
    const over = await w.order();
    await w.credit(over, wallet, 2000).expect(201);
    expect(
      ((await cancel(over, 'NOT_PAID').expect(409)).body as Json).reason,
    ).toBe('paid_order');
    expect(await w.paymentStatus(over.reference)).toBe('OVERPAID');
  });

  it('cancels an underpaid order only after the window and marks the money for refund', async () => {
    const p = await underpaid(500);
    const inventory = p.inventory ?? '';
    expect(
      ((await cancel(p, 'UNDERPAID_WINDOW').expect(409)).body as Json).reason,
    ).toBe('window_open');
    await ago(p, 7 * HOUR - 60_000);
    expect(
      ((await cancel(p, 'UNDERPAID_WINDOW').expect(409)).body as Json).reason,
    ).toBe('window_open');
    await ago(p, 7 * HOUR + 1000);
    const res = (await cancel(p, 'UNDERPAID_WINDOW').expect(200)).body as Json;
    expect(res).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUND_DUE',
      receivedFils: 500,
    });
    expect(await w.paymentStatus(p.reference)).toBe('REFUND_DUE');
    expect(await holding(p)).toBe(0);
    expect(await w.reserved(inventory)).toBe(0);
    const later = (await w.credit(p, wallet, 700).expect(201)).body as Json;
    expect(later.payment?.paymentStatus).toBe('REFUND_DUE');
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(0);
    const status = await w.db.query<{ s: string }>(
      'SELECT status::text AS s FROM app.orders WHERE id = $1',
      [p.id],
    );
    expect(status.rows[0].s).toBe('CANCELLED');
    const plain = await w.order();
    expect(
      ((await cancel(plain, 'UNDERPAID_WINDOW').expect(409)).body as Json)
        .reason,
    ).toBe('not_underpaid');
  });

  it('keeps cancelling to Finance with a fresh second factor and valid reasons', async () => {
    const p = await w.order();
    for (const as of ['owner', 'sales', 'keeper']) {
      await cancel(p, 'NOT_PAID', as).expect(403);
    }
    await w
      .post(`/staff/finance/orders/${p.reference}/cancel`, {
        reason: 'NOT_PAID',
      })
      .expect(401);
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        p.who.cookie,
      )
      .expect(401);
    const stale = await w.stale('finance');
    expect(
      (await cancel(p, 'NOT_PAID', 'finance', stale).expect(403)).body,
    ).toEqual({ error: 'step_up_required' });
    for (const reason of [undefined, '', 'OTHER', 5, 'not_paid']) {
      await cancel(p, reason).expect(400);
    }
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID', extra: 1 },
        w.staff.finance,
      )
      .expect(400);
    await cancel({ ...p, reference: 'KW-0000-0000' }, 'NOT_PAID').expect(404);
    const status = await w.db.query<{ s: string }>(
      'SELECT status::text AS s FROM app.orders WHERE id = $1',
      [p.id],
    );
    expect(status.rows[0].s).toBe('OPEN');
  });

  it('ends in a consistent state when a cancel and a verification arrive together', async () => {
    for (let i = 0; i < 4; i += 1) {
      const p = await w.order(1, { mode: 'WAREHOUSE' });
      const inventory = p.inventory ?? '';
      const [c, v] = await Promise.all([
        cancel(p, 'NOT_PAID'),
        w.credit(p, wallet, 300),
      ]);
      const row = await w.db.query<{ status: string; payment: string }>(
        'SELECT status::text AS status, payment_status::text AS payment FROM app.orders WHERE id = $1',
        [p.id],
      );
      if (row.rows[0].status === 'CANCELLED') {
        expect(c.status).toBe(200);
        expect(v.status).toBe(201);
        expect(row.rows[0].payment).toBe('REFUND_DUE');
        expect(await holding(p)).toBe(0);
        expect(await w.reserved(inventory)).toBe(0);
        expect(
          await w.count(
            'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
            [p.id],
          ),
        ).toBe(0);
      } else {
        expect(c.status).toBe(409);
        expect(row.rows[0].payment).toBe('UNDERPAID');
        expect(await holding(p)).toBe(1);
      }
    }
  });
});

describe('cancel authority and effects in the database (db)', () => {
  const connect = (user: string, secret: string) =>
    new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user,
      password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
    });
  const w = new World();
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await w.start();
    await app.connect();
  });
  afterAll(async () => {
    await app.end();
    await w.stop();
  });

  it('lets only an active Finance actor cancel and applies the effects for any cancel', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const cancelAs = async (actor: string | null) => {
      await app.query('BEGIN');
      await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
        actor ?? '',
      ]);
      try {
        await app.query(
          `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
          [p.id],
        );
        await app.query('ROLLBACK');
        return 'allowed';
      } catch (error) {
        await app.query('ROLLBACK');
        return (error as { code?: string }).code ?? 'error';
      }
    };
    expect(await cancelAs(null)).toBe('42501');
    expect(await cancelAs(p.who.id)).toBe('42501');
    expect(await cancelAs(w.ids.sales)).toBe('42501');
    expect(await cancelAs(w.ids.owner)).toBe('42501');
    expect(await cancelAs(w.ids.finance)).toBe('allowed');
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
      [p.id],
    );
    expect(await w.reserved(p.inventory ?? '')).toBe(0);
    const state = await w.db.query<{ state: string }>(
      'SELECT state::text AS state FROM app.fulfillment_allocations WHERE order_id = $1',
      [p.id],
    );
    expect(state.rows.map((r) => r.state)).toEqual(['CANCELLED']);
  });
});
