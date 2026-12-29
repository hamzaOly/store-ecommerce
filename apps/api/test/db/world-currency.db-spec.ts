import { randomBytes } from 'node:crypto';
import { World } from './stage7-world.js';

type Json = Record<string, unknown> & {
  order?: { currency: string; destinationCountry: string | null };
  reason?: string;
  items?: Record<string, unknown>[];
};

describe('two currencies and any country (db)', () => {
  const w = new World();
  beforeAll(() => w.start());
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
    await w.db.query('DELETE FROM app.refund_policies WHERE created_by = $1', [
      w.admin,
    ]);
    await w.stop();
  });

  const price = (id: string, body: object) =>
    w.post(`/staff/variants/${id}/prices`, body, w.staff.owner);

  it('keeps separate price histories for the dinar and the dollar', async () => {
    const v = await w.variant('DROPSHIPPING', 1000);
    await price(v.id, { amountFils: 141, currency: 'USD' }).expect(201);
    await price(v.id, { amountFils: 141, currency: 'USD' }).expect(409);
    await price(v.id, { amountFils: 141 }).expect(201);
    const res = await w
      .get(`/staff/variants/${v.id}/prices`, w.staff.owner)
      .expect(200);
    const current = ((res.body as Json).items ?? []).filter((i) => i.current);
    expect(
      current
        .map((i) => [i.currency, i.amountFils])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['JOD', 141],
      ['USD', 141],
    ]);
  });

  it('prices the cart per currency and hides a missing price', async () => {
    const v = await w.variant('DROPSHIPPING', 1000);
    const p = await w.order(2, { usd: 1450 });
    await w.db.query(
      `INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at)
       SELECT id, x.v, 1, now() FROM app.carts, unnest($2::uuid[]) AS x(v) WHERE user_id = $1`,
      [p.who.id, [v.id, p.variant.id]],
    );
    const usd = (await w.get('/cart?currency=USD', p.who.cookie).expect(200))
      .body as Json;
    expect(usd).toMatchObject({ currency: 'USD', subtotalFils: 1450 });
    const jod = (await w.get('/cart', p.who.cookie).expect(200)).body as Json;
    expect(jod).toMatchObject({ currency: 'JOD', subtotalFils: 1600 });
    await w.get('/cart?currency=EUR', p.who.cookie).expect(400);
    const refused = await w
      .post(
        '/checkout',
        {
          checkoutKey: randomBytes(12).toString('hex'),
          consent: true,
          currency: 'USD',
          deliveryMethod: 'PICKUP',
        },
        p.who.cookie,
      )
      .expect(409);
    expect((refused.body as Json).reason).toBe('unavailable');
  });

  it('stores the order in dollars with its country', async () => {
    const p = await w.order(2, { usd: 1450, delivery: true });
    const res = (await w.get(`/orders/${p.reference}`, p.who.cookie)).body as {
      order: object;
    };
    expect(res.order).toMatchObject({
      currency: 'USD',
      destinationCountry: 'DE',
      productsTotalFils: 2900,
    });
  });

  it('refuses mixing currencies inside one order', async () => {
    const p = await w.order(1, { usd: 1450 });
    await expect(
      w.db.query(
        `INSERT INTO app.order_versions (order_id, version_number, delivery_method, products_total_fils, currency) VALUES ($1, 2, 'PICKUP', 600, 'JOD')`,
        [p.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      w.db.query(
        `INSERT INTO app.order_items (version_id, variant_id, price_id, sku, name_ar, name_en, quantity, unit_price_fils, line_total_fils)
         SELECT v.id, p.variant_id, p.id, 'X', 'x', 'x', 1, p.amount_fils, p.amount_fils
           FROM app.order_versions v, app.variant_prices p
          WHERE v.order_id = $1 AND p.variant_id = $2 AND p.currency = 'JOD'`,
        [p.id, p.variant.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('posts a dollar receipt in dollars and asks the owner for its refund', async () => {
    const wallet = await w.wallet('usd');
    const p = await w.order(1, { usd: 1450 });
    await w.confirmMessage(p);
    const paid = (await w.credit(p, wallet, 1450).expect(201)).body as {
      payment: object;
    };
    expect(paid.payment).toMatchObject({
      paymentStatus: 'PAID_VERIFIED',
      currency: 'USD',
    });
    const posting = await w.db.query(
      'SELECT currency, amount_fils::int AS amount FROM app.financial_postings WHERE order_id = $1',
      [p.id],
    );
    expect(posting.rows).toEqual([{ currency: 'USD', amount: 1450 }]);
    await w.db.query(
      `INSERT INTO app.refund_policies (version, owner_approval_threshold_fils, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.refund_policies), 100000, now(), $1)`,
      [w.admin],
    );
    await w
      .post(
        `/staff/orders/${p.reference}/refunds`,
        {
          requestKey: `jod-${w.t}`,
          amountFils: 50,
          reason: 'PAYMENT_ERROR',
          currency: 'JOD',
        },
        w.staff.finance,
      )
      .expect(409);
    const refund = (
      await w
        .post(
          `/staff/orders/${p.reference}/refunds`,
          {
            requestKey: `usd-${w.t}`,
            amountFils: 50,
            reason: 'PAYMENT_ERROR',
            currency: 'USD',
          },
          w.staff.finance,
        )
        .expect(201)
    ).body as { refund: object };
    expect(refund.refund).toMatchObject({
      currency: 'USD',
      ownerApprovalRequired: true,
    });
  });

  it('reports each currency alone', async () => {
    const day = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    const report = async (currency: string) =>
      (
        await w
          .get(
            `/staff/reports/revenue?from=${day}&to=${day}&currency=${currency}`,
            w.staff.owner,
          )
          .expect(200)
      ).body as { currency: string; totals: { receiptsFils: number } };
    const sum = async (currency: string) =>
      w.count(
        `SELECT coalesce(sum(amount_fils), 0) AS n FROM app.financial_postings
          WHERE currency = $1 AND kind = 'CUSTOMER_RECEIPT' AND (created_at AT TIME ZONE 'Asia/Amman')::date = $2::date`,
        [currency, day],
      );
    for (const currency of ['JOD', 'USD']) {
      const got = await report(currency);
      expect(got.currency).toBe(currency);
      expect(got.totals.receiptsFils).toBe(await sum(currency));
    }
  });
});
