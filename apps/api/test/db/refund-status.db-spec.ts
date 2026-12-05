import { pngBytes } from '../../src/images/image-fixtures.js';
import { World, type Placed } from './stage7-world.js';

describe('payment status after a refund (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('statwallet');
  });
  afterAll(async () => {
    const mine = [w.staffIds];
    await w.db.query(
      `DELETE FROM app.financial_postings WHERE refund_request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
      mine,
    );
    await w.db.query(
      `DELETE FROM app.refund_executions WHERE request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
      mine,
    );
    await w.db.query(
      `DELETE FROM app.refund_approvals WHERE request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
      mine,
    );
    await w.db.query(
      'DELETE FROM app.refund_requests WHERE requested_by = ANY($1)',
      mine,
    );
    await w.db.query(
      'DELETE FROM app.refund_policies WHERE created_by = ANY($1)',
      mine,
    );
    await w.stop();
  });

  const placed = async (credit: number): Promise<Placed> => {
    const p = await w.order();
    await w.confirmMessage(p);
    await w.credit(p, wallet, credit).expect(201);
    return p;
  };
  let sequence = 0;
  const refund = async (
    p: Placed,
    amountFils: number,
    finish:
      'VERIFIED_COMPLETE' | 'TRANSFER_SENT' | 'FAILED' = 'VERIFIED_COMPLETE',
  ): Promise<void> => {
    sequence += 1;
    const created = await w
      .post(
        `/staff/orders/${p.reference}/refunds`,
        {
          requestKey: `st-${sequence}`,
          amountFils,
          reason: 'PAYMENT_ERROR',
        },
        w.staff.finance,
      )
      .expect(201);
    const id = (created.body as { refund: { id: string } }).refund.id;
    await w
      .post(`/staff/refunds/${id}/finance-approval`, {}, w.staff.finance2)
      .expect(200);
    const sent = {
      outcome: 'TRANSFER_SENT',
      walletCode: wallet,
      outboundReference: `OUT-${w.t}-${sequence}`,
    };
    if (finish === 'FAILED') {
      await w
        .post(
          `/staff/refunds/${id}/executions`,
          { outcome: 'FAILED' },
          w.staff.finance,
        )
        .expect(200);
      return;
    }
    await w
      .post(`/staff/refunds/${id}/executions`, sent, w.staff.finance)
      .expect(200);
    if (finish === 'VERIFIED_COMPLETE') {
      await w
        .post(
          `/staff/refunds/${id}/executions`,
          {
            outcome: 'VERIFIED_COMPLETE',
            proof: { data: pngBytes(32, 32).toString('base64') },
          },
          w.staff.finance,
        )
        .expect(200);
    }
  };

  beforeAll(async () => {
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 1_000_000 },
        w.staff.owner,
      )
      .expect(201);
  });

  it('marks a full refund as REFUNDED', async () => {
    const p = await placed(1200);
    await refund(p, 1200);
    expect(await w.paymentStatus(p.reference)).toBe('REFUNDED');
  });

  it('marks a smaller refund as PARTIAL_REFUND and then REFUNDED', async () => {
    const p = await placed(1200);
    await refund(p, 300);
    expect(await w.paymentStatus(p.reference)).toBe('PARTIAL_REFUND');
    await refund(p, 900);
    expect(await w.paymentStatus(p.reference)).toBe('REFUNDED');
  });

  it('settles an overpayment once the excess is refunded', async () => {
    const p = await placed(1500);
    expect(await w.paymentStatus(p.reference)).toBe('OVERPAID');
    await refund(p, 100);
    expect(await w.paymentStatus(p.reference)).toBe('OVERPAID');
    await refund(p, 200);
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
  });

  it('leaves the status alone until the refund is verified complete', async () => {
    const p = await placed(1200);
    await refund(p, 300, 'TRANSFER_SENT');
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
    await refund(p, 200, 'FAILED');
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
  });

  it('keeps a cancelled order refund-due until the credits are all refunded', async () => {
    const p = await placed(1200);
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
      [p.id],
    );
    expect(await w.paymentStatus(p.reference)).toBe('REFUND_DUE');
    await refund(p, 400);
    expect(await w.paymentStatus(p.reference)).toBe('PARTIAL_REFUND');
    await refund(p, 800);
    expect(await w.paymentStatus(p.reference)).toBe('REFUNDED');
  });

  it('never shows a cancelled order as paid after a partial refund', async () => {
    const p = await placed(1500);
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
      [p.id],
    );
    await refund(p, 300);
    expect(await w.paymentStatus(p.reference)).toBe('PARTIAL_REFUND');
  });

  it('lets Sales see that an order was refunded and nothing else', async () => {
    const p = await placed(1200);
    await refund(p, 1200);
    const detail = (
      await w
        .get(`/staff/sales/orders/${p.reference}`, w.staff.sales)
        .expect(200)
    ).body as { order: { paymentStatus: string } } & Record<string, unknown>;
    expect(detail.order.paymentStatus).toBe('REFUNDED');
    expect(Object.keys(detail).sort()).toEqual(
      ['handedAt', 'id', 'order', 'salesLinkOpens'].sort(),
    );
    expect(Object.keys(detail.order)).not.toContain('refunds');
    const list = (
      await w.get('/staff/sales/orders?limit=100', w.staff.sales).expect(200)
    ).body as { items: { reference: string; paymentStatus: string }[] };
    expect(
      list.items.find((i) => i.reference === p.reference)?.paymentStatus,
    ).toBe('REFUNDED');
  });
});
