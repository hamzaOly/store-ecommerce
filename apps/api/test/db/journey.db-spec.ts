import { randomBytes, randomInt } from 'node:crypto';
import request from 'supertest';
import { pngBytes } from '../../src/images/image-fixtures.js';
import { ORIGIN, World, type Placed } from './stage7-world.js';

type Json = {
  items?: { slug: string; available: boolean }[];
  variants?: { id: string }[];
  order?: { reference: string };
  financeWhatsappE164?: string | null;
  payment?: { paymentStatus: string; handedToSales: boolean };
  refund?: { id: string; status: string };
};

const SYSTEM_NUMBER = '+962790000001';

describe('release-one journey (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('journey');
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 100_000 },
        w.staff.owner,
      )
      .expect(201);
    const known = await w.count(
      'SELECT count(*) AS n FROM app.contact_channel_policies',
    );
    if (known === 0) {
      await w.db.query(
        `INSERT INTO app.contact_channel_policies (version, finance_whatsapp_e164, sales_whatsapp_e164, active_from, created_by)
         VALUES (1, $1, $2, clock_timestamp() - interval '1 minute', $3)`,
        [SYSTEM_NUMBER, '+962790000002', w.admin],
      );
    }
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

  const put = (path: string, body: unknown, cookie: string) =>
    request(w.app.getHttpServer())
      .put(path)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .set('Cookie', cookie)
      .send(JSON.stringify(body));

  const placed = async (reference: string, phone: string): Promise<Placed> => {
    const row = await w.db.query<{ id: string; at: Date; user: string }>(
      'SELECT id, created_at AS at, user_id AS "user" FROM app.orders WHERE reference = $1',
      [reference],
    );
    return {
      reference,
      id: row.rows[0].id,
      createdAt: row.rows[0].at,
      who: { id: row.rows[0].user, phone, cookie: '' },
    };
  };

  for (const locale of ['ar', 'en'] as const) {
    it(`takes a customer from browsing to a completed refund in ${locale}`, async () => {
      const variant = await w.variant('WAREHOUSE', 600, 50);
      const list = (await w.get('/catalog/products').expect(200)).body as Json;
      const slug = `s7-p-${w.t}`;
      expect(list.items?.some((i) => i.slug === slug && i.available)).toBe(
        true,
      );
      const detail = (await w.get(`/catalog/products/${slug}`).expect(200))
        .body as Json;
      expect(detail.variants?.map((v) => v.id)).toContain(variant.id);

      const phone = `+96279${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
      await w.post('/auth/otp/request', { phone, locale }).expect(202);
      const text = w.otp.lastTo(phone)?.text ?? '';
      const code = /\d{6}/.exec(text)?.[0] ?? '';
      expect(code).toHaveLength(6);
      expect(text.includes('رمز') ? 'ar' : 'en').toBe(locale);
      const signed = await w
        .post('/auth/otp/verify', { phone, code, locale })
        .expect(200);
      const cookie = (signed.headers['set-cookie'] as unknown as string[])
        .map((c) => c.split(';')[0])
        .find((c) => c.startsWith('__Host-store_session='));
      expect(cookie).toBeDefined();

      await put(`/cart/items/${variant.id}`, { quantity: 2 }, cookie!).expect(
        200,
      );
      const checkout = await w
        .post(
          '/checkout',
          {
            checkoutKey: randomBytes(12).toString('hex'),
            deliveryMethod: 'PICKUP',
            consent: true,
          },
          cookie,
        )
        .expect(201);
      const reference = (checkout.body as Json).order!.reference;
      const mine = (await w.get(`/orders/${reference}`, cookie).expect(200))
        .body as Json;
      expect(typeof mine.financeWhatsappE164).toBe('string');

      const p = await placed(reference, phone);
      await w.confirmMessage(p);
      const paid = await w.credit(p, wallet, 1200).expect(201);
      expect((paid.body as Json).payment).toMatchObject({
        paymentStatus: 'PAID_VERIFIED',
        handedToSales: true,
      });
      const queue = (
        await w.get('/staff/sales/orders', w.staff.sales).expect(200)
      ).body as { items: { reference: string }[] };
      expect(queue.items.map((i) => i.reference)).toContain(reference);
      await w
        .get(`/staff/sales/orders/${reference}`, w.staff.sales)
        .expect(200);

      const asked = await w
        .post(
          `/staff/orders/${reference}/refunds`,
          {
            requestKey: `rk-${randomBytes(4).toString('hex')}`,
            amountFils: 300,
            reason: 'PAYMENT_ERROR',
          },
          w.staff.finance,
        )
        .expect(201);
      const id = (asked.body as Json).refund!.id;
      await w
        .post(`/staff/refunds/${id}/finance-approval`, {}, w.staff.finance2)
        .expect(200);
      await w
        .post(
          `/staff/refunds/${id}/executions`,
          {
            outcome: 'TRANSFER_SENT',
            walletCode: wallet,
            outboundReference: `OUT-${randomBytes(6).toString('hex')}`,
          },
          w.staff.finance,
        )
        .expect(200);
      const done = await w
        .post(
          `/staff/refunds/${id}/executions`,
          {
            outcome: 'VERIFIED_COMPLETE',
            proof: { data: pngBytes(32, 32).toString('base64') },
          },
          w.staff.finance,
        )
        .expect(200);
      expect((done.body as { status: string }).status).toBe(
        'VERIFIED_COMPLETE',
      );
    });
  }

  it('gives each payment outcome its own status: exact, over, under and late', async () => {
    const exact = await w.order(2, { mode: 'WAREHOUSE' });
    const over = await w.order(2, { mode: 'WAREHOUSE' });
    const under = await w.order(2, { mode: 'WAREHOUSE' });
    const late = await w.order(2, { mode: 'WAREHOUSE' });
    const status = async (p: Placed) => await w.paymentStatus(p.reference);
    await w.credit(exact, wallet, 1200).expect(201);
    await w.credit(over, wallet, 1500).expect(201);
    await w.credit(under, wallet, 500).expect(201);
    const at = (
      await w.db.query<{ at: Date }>(
        `SELECT max(r.expires_at) AS at FROM app.stock_reservations r JOIN app.fulfillment_allocations a ON a.id = r.allocation_id WHERE a.order_id = $1`,
        [late.id],
      )
    ).rows[0].at;
    await w.sweeper.releaseDue(new Date(at.getTime() + 1000));
    await w.credit(late, wallet, 1200).expect(201);
    expect(await status(exact)).toBe('PAID_VERIFIED');
    expect(await status(over)).toBe('OVERPAID');
    expect(await status(under)).toBe('UNDERPAID');
    expect(await status(late)).toBe('PAID_VERIFIED');
  });
});
