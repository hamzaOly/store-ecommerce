import { OnlinePaymentsService } from '../../src/online/online-payments.service.js';
import { World, type Placed } from './stage7-world.js';

type Json = {
  approveUrl?: string;
  reason?: string;
  status?: string;
  paymentStatus?: string;
  enabled?: boolean;
};

describe('PayPal sandbox payment (db)', () => {
  const w = new World();
  let online: OnlinePaymentsService;
  beforeAll(async () => {
    await w.start();
    online = w.app.get(OnlinePaymentsService, { strict: false });
  });
  afterAll(() => w.stop());
  beforeEach(() => w.paypal.reset());

  const url = (p: Placed) => `/orders/${p.reference}/paypal`;
  const start = (p: Placed, cookie = p.who.cookie) =>
    w.post(url(p), {}, cookie);
  const capture = (p: Placed, cookie = p.who.cookie) =>
    w.post(`${url(p)}/capture`, {}, cookie);
  const body = (res: { body: unknown }) => res.body as Json;
  const state = async (p: Placed) =>
    (
      await w.db.query<{ status: string }>(
        'SELECT status::text AS status FROM app.online_payments WHERE order_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
        [p.id],
      )
    ).rows[0]?.status;
  const credits = (p: Placed) =>
    w.count(
      'SELECT count(*) AS n FROM app.wallet_credit_verifications WHERE order_id = $1',
      [p.id],
    );
  const handed = (p: Placed) =>
    w.count(
      'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
      [p.id],
    );

  it('pays a dollar order once and hands it to Sales', async () => {
    const p = await w.order(2, { usd: 1450, mode: 'WAREHOUSE' });
    const first = body(await start(p).expect(200));
    expect(first.approveUrl).toMatch(/^https:\/\/www\.sandbox\.paypal\.com\//);
    expect(body(await start(p).expect(200)).approveUrl).toBe(first.approveUrl);
    expect(w.paypal.created.at(-1)).toMatchObject({
      reference: p.reference,
      value: '29.00',
    });
    const both = await Promise.all([capture(p), capture(p)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(body(await capture(p).expect(200))).toEqual({
      status: 'COMPLETED',
      paymentStatus: 'PAID_VERIFIED',
    });
    expect(await credits(p)).toBe(1);
    expect(await handed(p)).toBe(1);
    const posted = await w.db.query(
      'SELECT currency, amount_fils::int AS amount FROM app.financial_postings WHERE order_id = $1',
      [p.id],
    );
    expect(posted.rows).toEqual([{ currency: 'USD', amount: 2900 }]);
    await start(p).expect(409);
  });

  it('refuses dinar orders, other customers and orders without a session', async () => {
    const jod = await w.order(1);
    expect(body(await start(jod).expect(409)).reason).toBe(
      'currency_not_supported',
    );
    const usd = await w.order(1, { usd: 500 });
    const other = await w.customer();
    await start(usd, other.cookie).expect(404);
    await capture(usd, other.cookie).expect(404);
    await w.get(url(usd), other.cookie).expect(404);
    await w.post(url(usd), {}).expect(401);
    expect(body(await capture(usd).expect(409)).reason).toBe('not_started');
  });

  it('does not count a return from PayPal without approval as paid', async () => {
    const p = await w.order(1, { usd: 500 });
    await start(p).expect(200);
    w.paypal.refuse = 'ORDER_NOT_APPROVED';
    expect(body(await capture(p).expect(409)).reason).toBe('not_approved');
    w.paypal.refuse = 'INSTRUMENT_DECLINED';
    expect(body(await capture(p).expect(409)).reason).toBe('payment_declined');
    expect(await state(p)).toBe('CREATED');
    expect(await credits(p)).toBe(0);
    w.paypal.refuse = null;
    await capture(p).expect(200);
    expect(await credits(p)).toBe(1);
  });

  it.each([
    [{ value: '1.00' }, 'amount_mismatch'],
    [{ currency: 'EUR' }, 'amount_mismatch'],
    [{ customId: 'ST-AAAA-BBBB' }, 'reference_mismatch'],
  ])('sends a wrong capture %j to review', async (change, reason) => {
    const p = await w.order(1, { usd: 500 });
    await start(p).expect(200);
    w.paypal.change = change;
    expect(body(await capture(p).expect(200))).toEqual({
      status: 'REVIEW',
      paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    });
    expect(await credits(p)).toBe(0);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.online_review' AND details->>'reason' = $2`,
        [p.id, reason],
      ),
    ).toBe(1);
    await start(p).expect(409);
  });

  it('takes no money after the hold is released', async () => {
    const p = await w.order(1, { usd: 500, mode: 'WAREHOUSE' });
    await start(p).expect(200);
    await w.sweeper.releaseDue(new Date(Date.now() + 2 * 3_600_000));
    const calls = w.paypal.requests.length;
    expect(body(await capture(p).expect(409)).reason).toBe('hold_released');
    expect(w.paypal.requests).toHaveLength(calls);
  });

  it('recovers a lost reply, keeps the stock meanwhile and credits once', async () => {
    const p = await w.order(1, { usd: 500, mode: 'WAREHOUSE' });
    await start(p).expect(200);
    w.paypal.lost = true;
    await capture(p).expect(502);
    expect(await state(p)).toBe('CAPTURING');
    await w.sweeper.releaseDue(new Date(Date.now() + 2 * 3_600_000));
    expect(await w.reserved(p.inventory as string)).toBe(1);
    w.paypal.lost = false;
    await online.reconcile(0);
    await online.reconcile(0);
    expect(await state(p)).toBe('COMPLETED');
    expect(await credits(p)).toBe(1);
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
  });

  it('marks a refund as due when the order was cancelled during the payment', async () => {
    const p = await w.order(1, { usd: 500, mode: 'WAREHOUSE' });
    await start(p).expect(200);
    w.paypal.lost = true;
    await capture(p).expect(502);
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect((res) => expect(res.status).toBeLessThan(300));
    await online.reconcile(0);
    expect(await credits(p)).toBe(1);
    expect(await w.paymentStatus(p.reference)).toBe('REFUND_DUE');
    expect(await handed(p)).toBe(0);
  });

  it('cancels and owes a refund when the stock is gone at payment time', async () => {
    const v = await w.variant('WAREHOUSE', 600, 1);
    const p = await w.order(1, { usd: 500, variant: v });
    await start(p).expect(200);
    w.paypal.lost = true;
    await capture(p).expect(502);
    await w.db.query(
      `UPDATE app.online_payments SET status = 'CREATED' WHERE order_id = $1`,
      [p.id],
    );
    await w.sweeper.releaseDue(new Date(Date.now() + 2 * 3_600_000));
    await w.order(1, { variant: v });
    await w.db.query(
      `UPDATE app.online_payments SET status = 'CAPTURING' WHERE order_id = $1`,
      [p.id],
    );
    await online.reconcile(0);
    expect(await state(p)).toBe('COMPLETED');
    expect(await w.paymentStatus(p.reference)).toBe('REFUND_DUE');
  });

  it('waits for a pending capture', async () => {
    const p = await w.order(1, { usd: 500 });
    await start(p).expect(200);
    w.paypal.change = { status: 'PENDING' };
    expect(body(await capture(p).expect(200)).status).toBe('PENDING');
    expect(await credits(p)).toBe(0);
    const held = [...w.paypal.held.values()].find(
      (h) => h.order.reference === p.reference,
    );
    if (held?.capture) {
      held.capture.status = 'COMPLETED';
    }
    expect(body(await capture(p).expect(200)).paymentStatus).toBe(
      'PAID_VERIFIED',
    );
  });

  it('says the provider is down without losing the order', async () => {
    const p = await w.order(1, { usd: 500 });
    w.paypal.down = true;
    await start(p).expect(502);
    w.paypal.down = false;
    await start(p).expect(200);
    expect(body(await w.get(url(p), p.who.cookie).expect(200))).toEqual({
      enabled: true,
      status: 'CREATED',
    });
  });

  it('lets Finance record the refund made in the PayPal dashboard', async () => {
    const p = await w.order(1, { usd: 500 });
    await start(p).expect(200);
    await capture(p).expect(200);
    const asked = await w
      .post(
        `/staff/orders/${p.reference}/refunds`,
        { requestKey: `pp-${w.t}`, amountFils: 500, reason: 'PAYMENT_ERROR' },
        w.staff.finance,
      )
      .expect(201);
    const { id } = (asked.body as { refund: { id: string } }).refund;
    await w
      .post(`/staff/refunds/${id}/finance-approval`, {}, w.staff.finance2)
      .expect(200);
    await w
      .post(`/staff/refunds/${id}/owner-approval`, {}, w.staff.owner)
      .expect(200);
    const sent = await w
      .post(
        `/staff/refunds/${id}/executions`,
        {
          outcome: 'TRANSFER_SENT',
          walletCode: 'paypal',
          outboundReference: `RF-${w.t}`,
        },
        w.staff.finance,
      )
      .expect(200);
    expect((sent.body as { status: string }).status).toBe('TRANSFER_SENT');
  });

  it('keeps PayPal out of the manual wallet steps', async () => {
    const p = await w.order(1, { usd: 500 });
    await w.confirmMessage(p);
    const manual = await w.credit(p, 'paypal', 500).expect(409);
    expect(body(manual).reason).toBe('wallet_online_only');
    const list = await w.get('/payment-methods').expect(200);
    expect(JSON.stringify(list.body)).not.toContain('paypal');
    await expect(
      w.db.query(
        `INSERT INTO app.wallet_credit_verifications (order_id, wallet_method_id, wallet_code, transaction_reference, amount_fils, credited_at, evidence_object_key, evidence_sha256, evidence_media_type, evidence_size_bytes, verified_by)
         SELECT $1, id, 'paypal', 'FORGED', 500, now(), 'k', decode(repeat('00', 32), 'hex'), 'x', 1, $2 FROM app.wallet_methods WHERE code = 'paypal'`,
        [p.id, w.admin],
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
