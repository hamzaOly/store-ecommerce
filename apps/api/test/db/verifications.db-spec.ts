import { createHash, randomBytes } from 'node:crypto';
import { jpegBytes, pngBytes } from '../../src/images/image-fixtures.js';
import { World, type Placed } from './stage7-world.js';

type Json = {
  error?: string;
  reason?: string;
  replayed?: boolean;
  verification?: {
    id: string;
    amountFils: number;
    walletCode: string;
    transactionReference: string;
    verifiedBy: string;
  };
  payment?: {
    paymentStatus: string;
    requiredFils: number;
    receivedFils: number;
    differenceFils: number;
    handedToSales: boolean;
  };
  items?: { id: string; amountFils: number }[];
};

const b64 = (bytes: Buffer) => bytes.toString('base64');

describe('wallet credit verification (db)', () => {
  const w = new World();
  let wallet = '';
  let other = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('verwallet');
    other = await w.wallet('verother');
  });
  afterAll(async () => {
    await w.stop();
  });

  const url = (p: Placed) =>
    `/staff/finance/orders/${p.reference}/verifications`;
  const payload = (p: Placed, extra: object = {}) => ({
    walletCode: wallet,
    transactionReference: `TX-${randomBytes(5).toString('hex')}`,
    amountFils: 1200,
    creditedAt: new Date(p.createdAt.getTime() + 1).toISOString(),
    evidence: { data: b64(pngBytes(32, 32)) },
    ...extra,
  });
  const verify = (p: Placed, extra: object = {}, as = 'finance') =>
    w.post(url(p), payload(p, extra), w.staff[as]);
  const handoffs = (p: Placed) =>
    w.count(
      'SELECT count(*) AS n FROM app.sales_handoffs WHERE order_id = $1',
      [p.id],
    );
  const credits = (p: Placed) =>
    w.count(
      'SELECT count(*) AS n FROM app.wallet_credit_verifications WHERE order_id = $1',
      [p.id],
    );

  it('verifies an exact payment, stores the evidence and hands the order to Sales', async () => {
    const p = await w.order();
    await w.confirmMessage(p);
    const before = w.store.files.size;
    const res = (
      await verify(p, { transactionReference: 'Exact-Ref-1' }).expect(201)
    ).body as Json;
    expect(res.replayed).toBe(false);
    expect(res.verification).toMatchObject({
      amountFils: 1200,
      walletCode: wallet,
      transactionReference: 'Exact-Ref-1',
      verifiedBy: w.ids.finance,
    });
    expect(res.payment).toEqual({
      paymentStatus: 'PAID_VERIFIED',
      requiredFils: 1200,
      receivedFils: 1200,
      differenceFils: 0,
      currency: 'JOD',
      handedToSales: true,
    });
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
    expect(await handoffs(p)).toBe(1);
    expect(w.store.files.size).toBe(before + 1);
    const row = await w.db.query<{
      evidence_object_key: string;
      evidence_sha256: Buffer;
      evidence_media_type: string;
      amount_fils: string;
    }>(
      'SELECT evidence_object_key, evidence_sha256, evidence_media_type, amount_fils::text FROM app.wallet_credit_verifications WHERE order_id = $1',
      [p.id],
    );
    const stored =
      w.store.files.get(row.rows[0].evidence_object_key) ?? Buffer.alloc(0);
    expect(row.rows[0].evidence_object_key).toMatch(
      new RegExp(`^evidence/${p.id}/`),
    );
    expect(
      row.rows[0].evidence_sha256.equals(
        createHash('sha256').update(stored).digest(),
      ),
    ).toBe(true);
    expect(row.rows[0].evidence_media_type).toBe('image/png');
    expect(row.rows[0].amount_fils).toBe('1200');
    const queue = (
      await w
        .get(`/staff/sales/orders/${p.reference}`, w.staff.sales)
        .expect(200)
    ).body as { order: { fulfillmentStatus: string } };
    expect(queue.order.fulfillmentStatus).toBe('SALES_REVIEW');
    const audit = await w.db.query<{
      details: { amountFils: number; status: string; wallet: string };
    }>(
      `SELECT details FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.verified'`,
      [p.id],
    );
    expect(audit.rows.map((r) => r.details)).toEqual([
      { amountFils: 1200, status: 'PAID_VERIFIED', wallet },
    ]);
    await verify(p, { evidence: { data: b64(jpegBytes(32, 32)) } }).expect(201);
  });

  it('replays the same reference and refuses reuse on another order or with another amount', async () => {
    const a = await w.order();
    const b = await w.order();
    const input = payload(a, { transactionReference: 'Reuse-Ref-9' });
    await w.post(url(a), input, w.staff.finance).expect(201);
    const files = w.store.files.size;
    const again = (await w.post(url(a), input, w.staff.finance).expect(200))
      .body as Json;
    expect(again.replayed).toBe(true);
    expect(again.payment?.paymentStatus).toBe('PAID_VERIFIED');
    const lower = await w
      .post(
        url(a),
        { ...input, transactionReference: 'REUSE-ref-9' },
        w.staff.finance,
      )
      .expect(200);
    expect((lower.body as Json).replayed).toBe(true);
    expect(w.store.files.size).toBe(files);
    expect(await credits(a)).toBe(1);
    expect(await handoffs(a)).toBe(1);
    expect(
      (
        (
          await w
            .post(url(a), { ...input, amountFils: 1300 }, w.staff.finance)
            .expect(409)
        ).body as Json
      ).reason,
    ).toBe('reference_conflict');
    expect(
      ((await w.post(url(b), input, w.staff.finance).expect(409)).body as Json)
        .reason,
    ).toBe('reference_reused');
    expect(await credits(b)).toBe(0);
    await w
      .post(
        url(b),
        payload(b, {
          transactionReference: 'Reuse-Ref-9',
          walletCode: other,
        }),
        w.staff.finance,
      )
      .expect(201);
    expect(await credits(b)).toBe(1);
  });

  it('sums transfers: a short payment is underpaid and the rest completes it once', async () => {
    const p = await w.order();
    await w.confirmMessage(p);
    const first = (await verify(p, { amountFils: 500 }).expect(201))
      .body as Json;
    expect(first.payment).toEqual({
      paymentStatus: 'UNDERPAID',
      requiredFils: 1200,
      receivedFils: 500,
      differenceFils: -700,
      currency: 'JOD',
      handedToSales: false,
    });
    expect(await handoffs(p)).toBe(0);
    await w
      .get(`/staff/sales/orders/${p.reference}`, w.staff.sales)
      .expect(404);
    const mismatch = await w.db.query<{
      kind: string;
      difference_fils: string;
      required_fils: string;
      received_fils: string;
    }>(
      'SELECT kind::text, difference_fils::text, required_fils::text, received_fils::text FROM app.payment_mismatches WHERE order_id = $1',
      [p.id],
    );
    expect(mismatch.rows).toEqual([
      {
        kind: 'UNDERPAID',
        difference_fils: '-700',
        required_fils: '1200',
        received_fils: '500',
      },
    ]);
    const second = (await verify(p, { amountFils: 700 }).expect(201))
      .body as Json;
    expect(second.payment).toEqual({
      paymentStatus: 'PAID_VERIFIED',
      requiredFils: 1200,
      receivedFils: 1200,
      differenceFils: 0,
      currency: 'JOD',
      handedToSales: true,
    });
    expect(await handoffs(p)).toBe(1);
    const list = (await w.get(url(p), w.staff.finance).expect(200))
      .body as Json;
    expect(list.items?.map((i) => i.amountFils)).toEqual([500, 700]);
    expect(list.payment?.receivedFils).toBe(1200);
  });

  it('proceeds on an overpayment and records the excess', async () => {
    const p = await w.order();
    const res = (await verify(p, { amountFils: 2000 }).expect(201))
      .body as Json;
    expect(res.payment).toEqual({
      paymentStatus: 'OVERPAID',
      requiredFils: 1200,
      receivedFils: 2000,
      differenceFils: 800,
      currency: 'JOD',
      handedToSales: true,
    });
    const mismatch = await w.db.query<{
      kind: string;
      difference_fils: string;
    }>(
      'SELECT kind::text, difference_fils::text FROM app.payment_mismatches WHERE order_id = $1',
      [p.id],
    );
    expect(mismatch.rows).toEqual([
      { kind: 'OVERPAID', difference_fils: '800' },
    ]);
    expect(await handoffs(p)).toBe(1);
  });

  it('gives one order and one reference the right result under concurrency', async () => {
    const p = await w.order();
    const [a, b] = await Promise.all([
      verify(p, { amountFils: 600 }),
      verify(p, { amountFils: 600 }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await w.paymentStatus(p.reference)).toBe('PAID_VERIFIED');
    expect(await handoffs(p)).toBe(1);
    expect(
      await w.count(
        'SELECT sum(amount_fils)::int AS n FROM app.wallet_credit_verifications WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(1200);
    const q = await w.order();
    const same = payload(q, { transactionReference: 'Race-Ref-1' });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => w.post(url(q), same, w.staff.finance)),
    );
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      200, 200, 200, 200, 201,
    ]);
    expect(await credits(q)).toBe(1);
    expect(await handoffs(q)).toBe(1);
  });

  it('lets only one of two orders claim the same reference when they arrive together', async () => {
    const a = await w.order();
    const b = await w.order();
    const ref = `Shared-${randomBytes(4).toString('hex')}`;
    const results = await Promise.all([
      w.post(
        url(a),
        payload(a, { transactionReference: ref }),
        w.staff.finance,
      ),
      w.post(
        url(b),
        payload(b, { transactionReference: ref }),
        w.staff.finance,
      ),
    ]);
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    const refused = results.find((r) => r.status === 409);
    expect((refused?.body as Json | undefined)?.reason).toBe(
      'reference_reused',
    );
    expect((await credits(a)) + (await credits(b))).toBe(1);
    expect((await handoffs(a)) + (await handoffs(b))).toBe(1);
  });

  it('checks every value and leaves no trace of a refused one', async () => {
    const p = await w.order();
    const png = b64(pngBytes(32, 32));
    for (const extra of [
      { amountFils: 0 },
      { amountFils: -5 },
      { amountFils: 12.5 },
      { amountFils: 1_000_000_001 },
      { amountFils: '1200' },
      { creditedAt: '2026-12-03' },
      { creditedAt: '2019-12-31T23:59:59Z' },
      { creditedAt: 'yesterday' },
      { creditedAt: 5 },
      { transactionReference: '' },
      { transactionReference: ' padded' },
      { transactionReference: 'x'.repeat(129) },
      { transactionReference: `a${String.fromCharCode(10)}b` },
      { walletCode: 'BAD CODE' },
      { claimId: 'nope' },
      { evidence: undefined },
      { evidence: { data: '' } },
      { evidence: { data: 'not base64!!' } },
      { evidence: { data: png, extra: 1 } },
      { extra: 1 },
    ]) {
      await verify(p, extra).expect(400);
    }
    for (const bytes of [
      Buffer.from('plain text'),
      Buffer.from('<svg/>'),
      pngBytes(32, 32).subarray(0, 50),
      pngBytes(2, 2),
    ]) {
      expect(
        (
          (await verify(p, { evidence: { data: b64(bytes) } }).expect(400))
            .body as Json
        ).error,
      ).toBe('invalid_image');
    }
    w.verdict.value = 'REJECTED';
    try {
      await verify(p).expect(400);
    } finally {
      w.verdict.value = 'CLEAN';
    }
    expect(
      (
        (
          await verify(p, {
            creditedAt: new Date(Date.now() + 3_600_000).toISOString(),
          }).expect(409)
        ).body as Json
      ).reason,
    ).toBe('credit_in_future');
    expect(
      (
        (
          await verify(p, {
            creditedAt: new Date(Date.now() - 86_400_000).toISOString(),
          }).expect(409)
        ).body as Json
      ).reason,
    ).toBe('credit_before_order');
    await verify(p, { walletCode: `nowhere-${w.t}` }).expect(404);
    const off = await w.wallet('verdead');
    await w
      .post(
        '/staff/config/wallet-methods',
        { code: off, nameAr: 'م', nameEn: 'Dead', active: false, payee: 'x' },
        w.staff.owner,
      )
      .expect(201);
    expect(
      ((await verify(p, { walletCode: off }).expect(409)).body as Json).reason,
    ).toBe('wallet_inactive');
    const foreign = await w.order();
    await w.confirmMessage(foreign);
    const claim = (
      await w
        .post(
          `/staff/finance/orders/${foreign.reference}/claims`,
          { walletCode: wallet, customerReference: 'FC' },
          w.staff.finance,
        )
        .expect(201)
    ).body as { id: string };
    await verify(p, { claimId: claim.id }).expect(404);
    await verify(p, { claimId: '00000000-0000-4000-8000-000000000000' }).expect(
      404,
    );
    await w
      .post(
        '/staff/finance/orders/ST-0000-0000/verifications',
        payload(p),
        w.staff.finance,
      )
      .expect(404);
    expect(await credits(p)).toBe(0);
    expect(await w.paymentStatus(p.reference)).toBe(
      'AWAITING_WALLET_INSTRUCTIONS',
    );
    const own = (
      await w
        .post(
          `/staff/finance/orders/${foreign.reference}/claims`,
          { walletCode: wallet, customerReference: 'OK' },
          w.staff.finance,
        )
        .expect(201)
    ).body as { id: string };
    const linked = (
      await w
        .post(
          url(foreign),
          payload(foreign, { claimId: own.id }),
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    const row = await w.db.query<{ claim_id: string }>(
      'SELECT claim_id FROM app.wallet_credit_verifications WHERE id = $1',
      [linked.verification?.id],
    );
    expect(row.rows[0].claim_id).toBe(own.id);
  });

  it('keeps verification to Finance with a fresh second factor', async () => {
    const p = await w.order();
    for (const as of ['owner', 'sales', 'keeper']) {
      await verify(p, {}, as).expect(403);
    }
    await w.post(url(p), payload(p)).expect(401);
    await w.post(url(p), payload(p), p.who.cookie).expect(401);
    const stale = await w.stale('finance');
    const refused = await w.post(url(p), payload(p), stale).expect(403);
    expect(refused.body).toEqual({ error: 'step_up_required' });
    expect(await credits(p)).toBe(0);
    await verify(p, {}, 'finance2').expect(201);
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.wallet_credit_verifications WHERE order_id = $1 AND verified_by = $2',
        [p.id, w.ids.finance2],
      ),
    ).toBe(1);
  });

  it('serves the evidence to staff with an audit and never across orders', async () => {
    const p = await w.order();
    const q = await w.order();
    const res = (await verify(p).expect(201)).body as Json;
    const id = res.verification?.id ?? '';
    const file = await w
      .get(`${url(p)}/${id}/evidence`, w.staff.finance)
      .expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toBe('no-store');
    expect(file.headers['content-disposition']).toBe('inline');
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.evidence_view'`,
        [p.id],
      ),
    ).toBe(1);
    await w.get(`${url(p)}/${id}/evidence`, w.staff.owner).expect(200);
    await w.get(`${url(q)}/${id}/evidence`, w.staff.finance).expect(404);
    await w.get(`${url(p)}/nope/evidence`, w.staff.finance).expect(404);
    await w
      .get(
        `${url(p)}/00000000-0000-4000-8000-000000000000/evidence`,
        w.staff.finance,
      )
      .expect(404);
    for (const as of ['sales', 'keeper']) {
      await w.get(`${url(p)}/${id}/evidence`, w.staff[as]).expect(403);
      await w.get(url(p), w.staff[as]).expect(403);
    }
    await w.get(url(p)).expect(401);
    await w
      .get('/staff/finance/orders/ST-0000-0000/verifications', w.staff.finance)
      .expect(404);
  });

  it('never revives a cancelled order and refuses a closed one', async () => {
    const p = await w.order();
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
      [p.id],
    );
    const res = (await verify(p).expect(201)).body as Json;
    expect(res.payment).toMatchObject({
      paymentStatus: 'REFUND_DUE',
      receivedFils: 1200,
      handedToSales: false,
    });
    expect(await handoffs(p)).toBe(0);
    const status = await w.db.query<{ s: string }>(
      'SELECT status::text AS s FROM app.orders WHERE id = $1',
      [p.id],
    );
    expect(status.rows[0].s).toBe('CANCELLED');
    const closed = await w.order();
    await w.db.query(`UPDATE app.orders SET status = 'CLOSED' WHERE id = $1`, [
      closed.id,
    ]);
    expect(((await verify(closed).expect(409)).body as Json).reason).toBe(
      'order_closed',
    );
    expect(await credits(closed)).toBe(0);
  });
});
