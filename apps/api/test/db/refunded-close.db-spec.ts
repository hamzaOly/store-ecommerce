import { readFileSync } from 'node:fs';
import pg from 'pg';
import { pngBytes } from '../../src/images/image-fixtures.js';
import { World, type Placed } from './stage7-world.js';

type Late = {
  verificationId: string;
  orderReference: string;
  amountFils: number;
  walletCode: string;
  returnRequested: boolean;
};
type Json = { reason?: string; items?: Late[]; refund?: { id: string } };

const HOUR = 3_600_000;

describe('closing refunded orders and late payments on them (db)', () => {
  const w = new World();
  const app = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_app',
    password: readFileSync('/run/secrets/pg_app_password', 'utf8').trim(),
  });
  let wallet = '';
  let sequence = 0;

  beforeAll(async () => {
    await w.start();
    await app.connect();
    wallet = await w.wallet('clwallet');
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
    await app.end();
    await w.stop();
  });

  const state = async (p: Placed) =>
    (
      await w.db.query<{
        status: string;
        payment: string;
        fulfilment: string;
      }>(
        `SELECT status::text AS status, payment_status::text AS payment, fulfillment_status::text AS fulfilment
           FROM app.orders WHERE id = $1`,
        [p.id],
      )
    ).rows[0];
  const audits = (p: Placed, action: string) =>
    w.count(
      'SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = $2',
      [p.id, action],
    );
  const cancelled = async (): Promise<Placed> => {
    const p = await w.order();
    await w
      .post(
        `/staff/finance/orders/${p.reference}/cancel`,
        { reason: 'NOT_PAID' },
        w.staff.finance,
      )
      .expect(200);
    await w.credit(p, wallet, 1200).expect(201);
    return p;
  };
  const requestRefund = async (
    p: Placed,
    amountFils: number,
    key = `cl-${w.t}-${(sequence += 1)}`,
    reason = 'CANCELLED_ORDER',
  ) => {
    const res = await w
      .post(
        `/staff/orders/${p.reference}/refunds`,
        { requestKey: key, amountFils, reason },
        w.staff.finance,
      )
      .expect(201);
    return (res.body as Json).refund?.id ?? '';
  };
  const finish = async (id: string) => {
    sequence += 1;
    await w
      .post(`/staff/refunds/${id}/finance-approval`, {}, w.staff.finance2)
      .expect(200);
    await w
      .post(
        `/staff/refunds/${id}/executions`,
        {
          outcome: 'TRANSFER_SENT',
          walletCode: wallet,
          outboundReference: `OUT-${w.t}-${sequence}`,
        },
        w.staff.finance,
      )
      .expect(200);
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
  };
  const late = async () =>
    (
      (await w.get('/staff/late-payments', w.staff.finance).expect(200))
        .body as Json
    ).items ?? [];

  it('closes a cancelled order once its refund is complete and audits it', async () => {
    const p = await cancelled();
    expect(await state(p)).toMatchObject({
      status: 'CANCELLED',
      payment: 'REFUND_DUE',
    });
    const id = await requestRefund(p, 1200);
    await finish(id);
    expect(await state(p)).toMatchObject({
      status: 'CLOSED',
      payment: 'REFUNDED',
    });
    expect(await audits(p, 'order.closed')).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.order_status_events
          WHERE order_id = $1 AND domain = 'ORDER' AND from_status = 'CANCELLED' AND to_status = 'CLOSED' AND actor_id = $2`,
        [p.id, w.ids.finance],
      ),
    ).toBe(1);
  });

  it('closes an order cancelled after the settlement window only after the last part of the refund', async () => {
    const p = await w.order();
    await w.confirmMessage(p);
    await w.credit(p, wallet, 500).expect(201);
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
    await finish(await requestRefund(p, 200));
    expect(await state(p)).toMatchObject({
      status: 'CANCELLED',
      payment: 'PARTIAL_REFUND',
    });
    expect(await audits(p, 'order.closed')).toBe(0);
    await finish(await requestRefund(p, 300));
    expect(await state(p)).toMatchObject({
      status: 'CLOSED',
      payment: 'REFUNDED',
    });
    expect(await audits(p, 'order.closed')).toBe(1);
  });

  it('keeps an open order open after a full refund', async () => {
    const p = await w.order();
    await w.confirmMessage(p);
    await w.credit(p, wallet, 1200).expect(201);
    await finish(await requestRefund(p, 1200, undefined, 'PAYMENT_ERROR'));
    expect(await state(p)).toMatchObject({
      status: 'OPEN',
      payment: 'REFUNDED',
    });
    expect(await audits(p, 'order.closed')).toBe(0);
  });

  it('records a late payment on a refunded order as money to return without reopening it', async () => {
    const p = await cancelled();
    await finish(await requestRefund(p, 1200));
    const before = await state(p);
    await w.credit(p, wallet, 700).expect(201);
    expect(await state(p)).toEqual({
      status: 'CLOSED',
      payment: 'REFUND_DUE',
      fulfilment: before.fulfilment,
    });
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(0);
    expect(await audits(p, 'payment.late_return_due')).toBe(1);
    const items = (await late()).filter(
      (i) => i.orderReference === p.reference,
    );
    expect(items).toMatchObject([
      { amountFils: 700, walletCode: wallet, returnRequested: false },
    ]);
    const key = `late-${items[0].verificationId}`;
    const id = await requestRefund(p, 700, key, 'LATE_PAYMENT');
    expect(
      (await late()).find((i) => i.orderReference === p.reference)
        ?.returnRequested,
    ).toBe(true);
    await finish(id);
    expect(await state(p)).toMatchObject({
      status: 'CLOSED',
      payment: 'REFUNDED',
    });
    expect(
      (await late()).filter((i) => i.orderReference === p.reference),
    ).toEqual([]);
    expect(await audits(p, 'order.closed')).toBe(1);
  });

  it('keeps a closed order closed while a late payment is returned in parts', async () => {
    const p = await cancelled();
    await finish(await requestRefund(p, 1200));
    await w.credit(p, wallet, 1500).expect(201);
    await finish(await requestRefund(p, 300, undefined, 'LATE_PAYMENT'));
    expect(await state(p)).toMatchObject({
      status: 'CLOSED',
      payment: 'PARTIAL_REFUND',
    });
    expect(
      (await late()).find((i) => i.orderReference === p.reference)?.amountFils,
    ).toBe(1500);
    await finish(await requestRefund(p, 1200, undefined, 'LATE_PAYMENT'));
    expect(await state(p)).toMatchObject({
      status: 'CLOSED',
      payment: 'REFUNDED',
    });
    expect(
      (await late()).filter((i) => i.orderReference === p.reference),
    ).toEqual([]);
  });

  it('requests the return of one late payment once when two Finance clicks race', async () => {
    const p = await cancelled();
    await finish(await requestRefund(p, 1200));
    await w.credit(p, wallet, 400).expect(201);
    const item = (await late()).find((i) => i.orderReference === p.reference);
    const body = {
      requestKey: `late-${item?.verificationId ?? ''}`,
      amountFils: 400,
      reason: 'LATE_PAYMENT',
    };
    const results = await Promise.all([
      w.post(`/staff/orders/${p.reference}/refunds`, body, w.staff.finance),
      w.post(`/staff/orders/${p.reference}/refunds`, body, w.staff.finance2),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 201,
    ]);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.refund_requests WHERE order_id = $1 AND reason = 'LATE_PAYMENT'`,
        [p.id],
      ),
    ).toBe(1);
  });

  it('still refuses credits on an order closed some other way', async () => {
    const p = await w.order();
    await w.db.query(`UPDATE app.orders SET status = 'CLOSED' WHERE id = $1`, [
      p.id,
    ]);
    const res = await w.credit(p, wallet, 1200).expect(409);
    expect((res.body as Json).reason).toBe('order_closed');
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.late_payment_returns WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(0);
  });

  it('shows late payments to Finance only', async () => {
    for (const as of ['sales', 'keeper', 'owner']) {
      await w.get('/staff/late-payments', w.staff[as]).expect(403);
    }
  });

  it('enforces the close and the late payment items in the database', async () => {
    const p = await cancelled();
    const asFinance = async (sql: string, params: unknown[]) => {
      await app.query('BEGIN');
      try {
        await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
          w.ids.finance,
        ]);
        await app.query(sql, params);
        await app.query('COMMIT');
        return null;
      } catch (error) {
        await app.query('ROLLBACK');
        return (error as { code?: string }).code ?? 'error';
      }
    };
    expect(
      await asFinance(`UPDATE app.orders SET status = 'CLOSED' WHERE id = $1`, [
        p.id,
      ]),
    ).toBe('23514');
    await finish(await requestRefund(p, 1200));
    expect(
      await asFinance(`UPDATE app.orders SET status = 'OPEN' WHERE id = $1`, [
        p.id,
      ]),
    ).toBe('23514');
    await w.credit(p, wallet, 300).expect(201);
    const verification = (
      await w.db.query<{ id: string }>(
        'SELECT verification_id AS id FROM app.late_payment_returns WHERE order_id = $1',
        [p.id],
      )
    ).rows[0].id;
    expect(
      await asFinance(
        'INSERT INTO app.late_payment_returns (order_id, verification_id, amount_fils) VALUES ($1, $2, 1)',
        [p.id, verification],
      ),
    ).toBe('42501');
    expect(
      await asFinance(
        'DELETE FROM app.late_payment_returns WHERE order_id = $1',
        [p.id],
      ),
    ).toBe('42501');
    await expect(
      w.db.query(
        'UPDATE app.late_payment_returns SET amount_fils = 1 WHERE order_id = $1',
        [p.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});
