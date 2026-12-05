import { randomBytes } from 'node:crypto';
import { World, type Placed } from './stage7-world.js';

type Json = {
  error?: string;
  reason?: string;
  refund?: { id: string; amountFils: number; reason: string };
};

describe('shortage amount and refund destination (db)', () => {
  const w = new World();
  let wallet = '';
  let other = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('shortwallet');
    other = await w.wallet('shortother');
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 1_000_000 },
        w.staff.owner,
      )
      .expect(201);
  });
  afterAll(async () => {
    const mine = [w.staffIds];
    await w.db.query(
      `DELETE FROM app.refund_executions WHERE request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
      mine,
    );
    await w.db.query(
      `DELETE FROM app.refund_approvals WHERE request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
      mine,
    );
    await w.db.query(
      `DELETE FROM app.financial_postings WHERE refund_request_id IN (SELECT id FROM app.refund_requests WHERE requested_by = ANY($1))`,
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

  const paid = async (): Promise<Placed> => {
    const p = await w.order();
    await w.confirmMessage(p);
    await w.credit(p, wallet, 1200).expect(201);
    return p;
  };
  const fail = async (p: Placed, quantity: number): Promise<void> => {
    const allocation = await w.one(
      'SELECT id FROM app.fulfillment_allocations WHERE order_id = $1',
      [p.id],
    );
    const made = (
      await w
        .post(
          `/staff/suppliers/orders/${p.reference}/purchase-orders`,
          {
            merchantReference: `PO-${randomBytes(4).toString('hex')}`,
            items: [{ allocationId: allocation, quantity: 2 }],
          },
          w.staff.sales,
        )
        .expect(201)
    ).body as { purchaseOrder: { id: string; items: { id: string }[] } };
    await w
      .post(
        `/staff/suppliers/purchase-orders/${made.purchaseOrder.id}/failures`,
        {
          itemId: made.purchaseOrder.items[0].id,
          reason: 'STOCK_REJECTED',
          affectedQuantity: quantity,
          evidenceReference: 'email:synthetic',
        },
        w.staff.sales,
      )
      .expect(201);
  };
  const ask = (p: Placed, body: object, as = 'sales') =>
    w.post(
      `/staff/orders/${p.reference}/refunds`,
      { requestKey: `sh-${randomBytes(4).toString('hex')}`, ...body },
      w.staff[as],
    );

  const amountOf = async (p: Placed): Promise<number[]> => {
    const res = (
      await w
        .get(`/staff/orders/${p.reference}/refunds`, w.staff.finance)
        .expect(200)
    ).body as { items: { amountFils: number }[] };
    return res.items.map((i) => i.amountFils);
  };

  it('keeps the refund list and every amount from Sales', async () => {
    const p = await paid();
    await fail(p, 1);
    await ask(p, { reason: 'SUPPLIER_SHORTAGE' }).expect(201);
    await w
      .get(`/staff/orders/${p.reference}/refunds`, w.staff.sales)
      .expect(403);
    await w.get('/staff/refunds', w.staff.sales).expect(403);
    await w.get('/staff/refunds', w.staff.keeper).expect(403);
    const finance = (await w.get('/staff/refunds', w.staff.finance).expect(200))
      .body as { items: unknown[] };
    expect(finance.items.length).toBeGreaterThan(0);
    await w.get('/staff/refunds', w.staff.owner).expect(200);
  });

  it('computes the shortage refund from the order price', async () => {
    const p = await paid();
    const none = (await ask(p, { reason: 'SUPPLIER_SHORTAGE' }).expect(409))
      .body as Json;
    expect(none.reason).toBe('no_shortage');
    await fail(p, 1);
    await ask(p, { reason: 'SUPPLIER_SHORTAGE', amountFils: 1200 }).expect(400);
    const first = (await ask(p, { reason: 'SUPPLIER_SHORTAGE' }).expect(201))
      .body as Json;
    expect(first.refund).toEqual({ id: first.refund!.id, status: 'REQUESTED' });
    expect(await amountOf(p)).toEqual([600]);
    const again = (await ask(p, { reason: 'SUPPLIER_SHORTAGE' }).expect(409))
      .body as Json;
    expect(again.reason).toBe('no_shortage');
  });

  it('keeps one request key idempotent for a shortage', async () => {
    const p = await paid();
    await fail(p, 2);
    const body = { requestKey: 'short-key', reason: 'SUPPLIER_SHORTAGE' };
    const a = (await ask(p, body).expect(201)).body as Json;
    expect(a.refund).toEqual({ id: a.refund!.id, status: 'REQUESTED' });
    expect(await amountOf(p)).toEqual([1200]);
    const b = (await ask(p, body).expect(200)).body as Json;
    expect(b.refund!.id).toBe(a.refund!.id);
  });

  it('lets Finance request a shortage and keeps other reasons manual', async () => {
    const p = await paid();
    await fail(p, 1);
    await ask(p, { reason: 'SUPPLIER_SHORTAGE' }, 'finance').expect(201);
    await ask(p, { reason: 'PAYMENT_ERROR', amountFils: 100 }, 'sales').expect(
      403,
    );
    await ask(p, { reason: 'PAYMENT_ERROR' }, 'finance').expect(400);
  });

  const approved = async (p: Placed, amountFils: number): Promise<string> => {
    const made = (
      await ask(p, { reason: 'PAYMENT_ERROR', amountFils }, 'finance').expect(
        201,
      )
    ).body as Json;
    const id = made.refund!.id;
    await w
      .post(`/staff/refunds/${id}/finance-approval`, {}, w.staff.finance2)
      .expect(200);
    return id;
  };

  it('sends a refund only to a wallet the customer paid with', async () => {
    const p = await paid();
    const id = await approved(p, 100);
    const refused = (
      await w
        .post(
          `/staff/refunds/${id}/executions`,
          {
            outcome: 'TRANSFER_SENT',
            walletCode: other,
            outboundReference: `OUT-${randomBytes(4).toString('hex')}`,
          },
          w.staff.finance,
        )
        .expect(409)
    ).body as Json;
    expect(refused.reason).toBe('destination_not_paying_wallet');
    await w
      .post(
        `/staff/refunds/${id}/executions`,
        {
          outcome: 'TRANSFER_SENT',
          walletCode: wallet,
          outboundReference: `OUT-${randomBytes(4).toString('hex')}`,
        },
        w.staff.finance,
      )
      .expect(200);
  });

  it('allows another wallet only with the Store Owner approval', async () => {
    await w
      .post('/staff/config/refund-policy', { thresholdFils: 50 }, w.staff.owner)
      .expect(201);
    const p = await paid();
    const id = await approved(p, 100);
    await w
      .post(`/staff/refunds/${id}/owner-approval`, {}, w.staff.owner)
      .expect(200);
    await w
      .post(
        `/staff/refunds/${id}/executions`,
        {
          outcome: 'TRANSFER_SENT',
          walletCode: other,
          outboundReference: `OUT-${randomBytes(4).toString('hex')}`,
        },
        w.staff.finance,
      )
      .expect(200);
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 1_000_000 },
        w.staff.owner,
      )
      .expect(201);
  });
});
