import { randomBytes } from 'node:crypto';
import { pngBytes } from '../../src/images/image-fixtures.js';
import { World, type Placed } from './stage7-world.js';

type Row = {
  period: string;
  receiptsFils: number;
  refundsFils: number;
  expensesFils: number;
  supplierCostFils: number;
  profitFils: number;
};
type Revenue = { rows: Row[]; totals: Omit<Row, 'period'>; notes: string[] };

const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Amman' });

describe('reports (db)', () => {
  const w = new World();
  let wallet = '';
  let order: Placed;
  let refundId = '';
  const range = () => `from=${today()}&to=${today()}`;

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('rptwallet');
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 1_000_000 },
        w.staff.owner,
      )
      .expect(201);
    order = await w.order();
    await w.confirmMessage(order);
    await w.credit(order, wallet, 1200).expect(201);
    const made = await w
      .post(
        `/staff/orders/${order.reference}/refunds`,
        {
          requestKey: `rp-${randomBytes(3).toString('hex')}`,
          amountFils: 300,
          reason: 'PAYMENT_ERROR',
        },
        w.staff.finance,
      )
      .expect(201);
    refundId = (made.body as { refund: { id: string } }).refund.id;
    const allocation = await w.one(
      'SELECT id FROM app.fulfillment_allocations WHERE order_id = $1',
      [order.id],
    );
    const po = (
      await w
        .post(
          `/staff/suppliers/orders/${order.reference}/purchase-orders`,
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
        `/staff/suppliers/purchase-orders/${po.purchaseOrder.id}/confirmations`,
        {
          itemId: po.purchaseOrder.items[0].id,
          acceptedQuantity: 2,
          confirmedUnitCostFils: 120,
          evidenceReference: 'email:synthetic',
        },
        w.staff.sales,
      )
      .expect(201);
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

  it('shows open refunds with their age and drops them when done', async () => {
    const open = (
      await w.get('/staff/reports/open-refunds', w.staff.finance).expect(200)
    ).body as {
      items: { id: string; status: string; ageHours: number }[];
      byStatus: Record<string, number>;
    };
    const mine = open.items.find((i) => i.id === refundId);
    expect(mine).toMatchObject({ status: 'REQUESTED' });
    expect(mine!.ageHours).toBeGreaterThanOrEqual(0);
    expect(open.byStatus.REQUESTED).toBeGreaterThan(0);
    await w
      .post(`/staff/refunds/${refundId}/finance-approval`, {}, w.staff.finance2)
      .expect(200);
    await w
      .post(
        `/staff/refunds/${refundId}/executions`,
        {
          outcome: 'TRANSFER_SENT',
          walletCode: wallet,
          outboundReference: `RP-${randomBytes(4).toString('hex')}`,
        },
        w.staff.finance,
      )
      .expect(200);
    await w
      .post(
        `/staff/refunds/${refundId}/executions`,
        {
          outcome: 'VERIFIED_COMPLETE',
          proof: { data: pngBytes(32, 32).toString('base64') },
        },
        w.staff.finance,
      )
      .expect(200);
    const after = (
      await w.get('/staff/reports/open-refunds', w.staff.owner).expect(200)
    ).body as { items: { id: string }[] };
    expect(after.items.some((i) => i.id === refundId)).toBe(false);
  });

  it('adds receipts, refunds and supplier cost into a profit line', async () => {
    const day = (
      await w
        .get(`/staff/reports/revenue?${range()}&unit=day`, w.staff.finance)
        .expect(200)
    ).body as Revenue;
    expect(day.rows).toHaveLength(1);
    const row = day.rows[0];
    expect(row.period).toBe(today());
    expect(row.receiptsFils).toBeGreaterThanOrEqual(1200);
    expect(row.refundsFils).toBeLessThanOrEqual(-300);
    expect(row.supplierCostFils).toBeGreaterThanOrEqual(240);
    expect(row.profitFils).toBe(
      row.receiptsFils +
        row.refundsFils +
        row.expensesFils -
        row.supplierCostFils,
    );
    expect(day.totals.profitFils).toBe(row.profitFils);
    expect(day.notes.join(' ')).toContain('pending owner');
    const month = (
      await w
        .get(`/staff/reports/revenue?${range()}`, w.staff.owner)
        .expect(200)
    ).body as Revenue;
    expect(month.rows[0].period).toMatch(/^\d{4}-\d{2}-01$/);
    expect(month.totals.receiptsFils).toBe(row.receiptsFils);
  });

  it('exports the postings as a safe csv and audits it', async () => {
    const res = await w
      .get(`/staff/reports/postings.csv?${range()}`, w.staff.finance)
      .expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('attachment');
    const lines = res.text.trim().split('\n');
    expect(lines[0]).toBe(
      'posting_key,created_at,kind,amount_minor,order_reference,refund_request,reversal_of,currency',
    );
    const mine = lines.filter((l) => l.includes(order.reference));
    expect(mine.map((l) => l.split(',')[2]).sort()).toEqual([
      'CUSTOMER_RECEIPT',
      'CUSTOMER_REFUND',
    ]);
    expect(mine.map((l) => l.split(',')[3]).sort()).toEqual(['-300', '1200']);
    const audit = await w.db.query(
      `SELECT count(*)::int AS n FROM app.audit_logs WHERE action = 'report.export' AND actor_id = $1`,
      [w.ids.finance],
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('reconciles supplier orders against confirmations and receipts', async () => {
    const res = (
      await w.get('/staff/reports/suppliers', w.staff.finance).expect(200)
    ).body as {
      items: {
        confirmedCostFils: number;
        purchaseOrders: number;
        confirmedQuantity: number;
        receivedQuantity: number;
        unreceivedQuantity: number;
      }[];
    };
    expect(
      res.items.some(
        (i) => i.confirmedCostFils >= 240 && i.purchaseOrders >= 1,
      ),
    ).toBe(true);
    for (const line of res.items) {
      expect(line.unreceivedQuantity).toBe(
        line.confirmedQuantity - line.receivedQuantity,
      );
    }
  });

  it('limits the reports to staff who may read costs and checks the query', async () => {
    for (const path of [
      `/staff/reports/revenue?${range()}`,
      '/staff/reports/suppliers',
      '/staff/reports/open-refunds',
      `/staff/reports/postings.csv?${range()}`,
    ]) {
      await w.get(path, w.staff.sales).expect(403);
      await w.get(path, w.staff.keeper).expect(403);
      await w.get(path).expect(401);
    }
    await w.get('/staff/reports/revenue', w.staff.finance).expect(400);
    await w
      .get(
        '/staff/reports/revenue?from=2026-12-05&to=2026-12-01',
        w.staff.finance,
      )
      .expect(400);
    await w
      .get(`/staff/reports/revenue?${range()}&unit=week`, w.staff.finance)
      .expect(400);
    await w
      .get(`/staff/reports/postings.csv?${range()}&unit=day`, w.staff.finance)
      .expect(400);
  });
});
