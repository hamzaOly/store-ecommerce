import { World, type Placed } from './stage7-world.js';

type Deadline = { kind: string; at: string } | null;
type Json = {
  reason?: string;
  deadline?: Deadline;
  items?: { reference: string; deadline: Deadline }[];
};

const HOUR = 3_600_000;

describe('Finance actions and deadlines (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('fawallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const detail = async (p: Placed) =>
    (
      (await w.get(`/staff/finance/orders/${p.reference}`, w.staff.finance))
        .body as Json
    ).deadline;
  const listed = async (p: Placed, query: string) => {
    const body = (
      await w
        .get(`/staff/finance/orders?limit=100${query}`, w.staff.finance)
        .expect(200)
    ).body as Json;
    return body.items?.find((i) => i.reference === p.reference)?.deadline;
  };
  const holdUntil = async (p: Placed) =>
    (
      await w.db.query<{ at: Date }>(
        `SELECT min(r.expires_at) AS at FROM app.stock_reservations r
           JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
          WHERE a.order_id = $1 AND r.status IN ('ACTIVE', 'EXTENDED')`,
        [p.id],
      )
    ).rows[0].at;

  it('shows the hold deadline until the message is confirmed', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const until = await holdUntil(p);
    expect(await detail(p)).toEqual({
      kind: 'HOLD',
      at: until.toISOString(),
    });
    expect(await listed(p, '&payment=AWAITING_WALLET_INSTRUCTIONS')).toEqual({
      kind: 'HOLD',
      at: until.toISOString(),
    });
    await w.confirmMessage(p);
    expect(await detail(p)).toBeNull();
  });

  it('shows the settlement deadline for an underpaid order and none once paid', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    await w.credit(p, wallet, 500).expect(201);
    const expected = (
      await w.db.query<{ at: Date }>(
        `SELECT (SELECT min(created_at) FROM app.payment_mismatches WHERE order_id = $1 AND kind = 'UNDERPAID')
              + make_interval(mins => (SELECT settlement_window_minutes FROM app.payment_policies
                                        WHERE active_from <= clock_timestamp()
                                        ORDER BY active_from DESC, version DESC LIMIT 1)) AS at`,
        [p.id],
      )
    ).rows[0].at;
    expect(await detail(p)).toEqual({
      kind: 'SETTLEMENT',
      at: expected.toISOString(),
    });
    expect(await listed(p, '&payment=UNDERPAID')).toEqual({
      kind: 'SETTLEMENT',
      at: expected.toISOString(),
    });
    await w.credit(p, wallet, 700).expect(201);
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
    expect(await detail(p)).toBeNull();
  });

  it('shows no deadline for a cancelled order', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    expect(await detail(p)).toBeNull();
  });

  it('lets only one of two Finance users record the same message', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const send = (as: string) =>
      w.post(
        `/staff/finance/orders/${p.reference}/message-receipt`,
        { senderPhone: p.who.phone },
        w.staff[as],
      );
    const results = await Promise.all([send('finance'), send('finance2')]);
    const codes = results.map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([201, 409]);
    const lost = results.find((r) => r.status === 409);
    expect((lost?.body as Json | undefined)?.reason).toBe('already_confirmed');
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.message_receipt_confirmations WHERE order_id = $1 AND sender_phone_matched',
        [p.id],
      ),
    ).toBe(1);
  });

  it('records the same transfer once when two Finance users send it together', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    const reference = `TX-SAME-${w.t}`;
    const results = await Promise.all([
      w.credit(p, wallet, 1200, { transactionReference: reference }),
      w.credit(
        p,
        wallet,
        1200,
        { transactionReference: reference },
        'finance2',
      ),
    ]);
    const codes = results.map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 201]);
    const again = results.find((r) => r.status === 200);
    expect((again?.body as { replayed?: boolean } | undefined)?.replayed).toBe(
      true,
    );
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.wallet_credit_verifications WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(1);
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
  });

  it('lets only one of two Finance users record one transfer with different amounts', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    const reference = `TX-RACE-${w.t}`;
    const results = await Promise.all([
      w.credit(p, wallet, 1200, { transactionReference: reference }),
      w.credit(
        p,
        wallet,
        1100,
        { transactionReference: reference },
        'finance2',
      ),
    ]);
    const codes = results.map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([201, 409]);
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.wallet_credit_verifications WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(1);
    const won = results[0].status === 201 ? 'PAID_VERIFIED' : 'UNDERPAID';
    expect(await w.paymentStatus(p.reference)).toBe(won);
  });

  it('lets only one of two Finance users cancel an unpaid order', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const cancel = (as: string) =>
      w.post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff[as],
      );
    const results = await Promise.all([cancel('finance'), cancel('finance2')]);
    const codes = results.map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'order.cancel'`,
        [p.id],
      ),
    ).toBe(1);
  });

  it('refuses a settlement rejection before the window ends', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(p);
    await w.credit(p, wallet, 500).expect(201);
    const early = await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'UNDERPAID_WINDOW' },
        w.staff.finance,
      )
      .expect(409);
    expect((early.body as Json).reason).toBe('window_open');
    await w.db.query(
      `UPDATE app.payment_mismatches SET created_at = now() - ($2::bigint * interval '1 millisecond') WHERE order_id = $1`,
      [p.id, 8 * HOUR],
    );
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'UNDERPAID_WINDOW' },
        w.staff.finance,
      )
      .expect(200);
    expect(await w.paymentStatus(p.reference)).toBe('REFUND_DUE');
    expect(await detail(p)).toBeNull();
  });

  it('refuses the Finance actions to Sales and the warehouse, and payment actions to the owner', async () => {
    const p = await w.order(2, { mode: 'WAREHOUSE' });
    const paid = await w.order(2, { mode: 'WAREHOUSE' });
    await w.confirmMessage(paid);
    await w.credit(paid, wallet, 1200).expect(201);
    const routes: [string, object][] = [
      ['message-receipt', { senderPhone: p.who.phone }],
      ['cancel', { reason: 'NOT_PAID' }],
      ['underpayment-notice', {}],
    ];
    for (const as of ['sales', 'keeper']) {
      for (const [route, body] of routes) {
        await w
          .post(
            `/staff/finance/orders/${p.reference}/${route}`,
            body,
            w.staff[as],
          )
          .expect(403);
      }
      await w.credit(p, wallet, 1200, {}, as).expect(403);
      await w
        .get(`/staff/finance/orders/${p.reference}`, w.staff[as])
        .expect(403);
      await w
        .post(
          `/staff/finance/orders/${paid.reference}/sales-link-opened`,
          {},
          w.staff[as],
        )
        .expect(403);
    }
    await w.credit(p, wallet, 1200, {}, 'owner').expect(403);
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.owner,
      )
      .expect(403);
    expect(await w.paymentStatus(p.reference)).toBe(
      'AWAITING_WALLET_INSTRUCTIONS',
    );
  });
});
