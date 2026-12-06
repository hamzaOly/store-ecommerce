import { randomBytes } from 'node:crypto';
import { pngBytes } from '../../src/images/image-fixtures.js';
import { World, type Placed } from './stage7-world.js';

type Refund = {
  id: string;
  status: string;
  ownerApprovalRequired: boolean;
  approvals: { kind: string }[];
  executions: { id: string; outcome: string; hasProof: boolean }[];
};
type Json = {
  error?: string;
  reason?: string;
  replayed?: boolean;
  refund?: Refund;
  items?: Refund[];
  total?: number;
  version?: number;
  thresholdFils?: number;
};

const proof = () => ({ data: pngBytes(32, 32).toString('base64') });

describe('refund routes (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('refwallet');
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 100_000 },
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
    await w.stop();
  });

  const paid = async (): Promise<Placed> => {
    const p = await w.order();
    await w.confirmMessage(p);
    await w.credit(p, wallet, 1200).expect(201);
    return p;
  };
  const ask = (p: Placed, body: object = {}, as = 'finance') =>
    w.post(
      `/staff/orders/${p.reference}/refunds`,
      {
        requestKey: `rk-${randomBytes(4).toString('hex')}`,
        amountFils: 300,
        reason: 'PAYMENT_ERROR',
        ...body,
      },
      w.staff[as],
    );
  const created = async (
    p: Placed,
    body: object = {},
  ): Promise<{ id: string; refund: Refund }> => {
    const res = (await ask(p, body).expect(201)).body as Json;
    return { id: res.refund!.id, refund: res.refund! };
  };
  const finance = (id: string, as = 'finance2') =>
    w.post(`/staff/refunds/${id}/finance-approval`, {}, w.staff[as]);
  const owner = (id: string, as = 'owner') =>
    w.post(`/staff/refunds/${id}/owner-approval`, {}, w.staff[as]);
  const run = (id: string, body: object, as = 'finance') =>
    w.post(`/staff/refunds/${id}/executions`, body, w.staff[as]);
  const setThreshold = (value: number) =>
    w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: value },
        w.staff.owner,
      )
      .expect(201);

  it('lets only the Store Owner version the threshold', async () => {
    const res = (
      await w
        .post(
          '/staff/config/refund-policy',
          { thresholdFils: 100_000 },
          w.staff.owner,
        )
        .expect(201)
    ).body as Json;
    expect(res.thresholdFils).toBe(100_000);
    await w
      .post(
        '/staff/config/refund-policy',
        { thresholdFils: 5 },
        w.staff.finance,
      )
      .expect(403);
    await w
      .post('/staff/config/refund-policy', { thresholdFils: 0 }, w.staff.owner)
      .expect(400);
    const list = (
      await w.get('/staff/config/refund-policy', w.staff.owner).expect(200)
    ).body as Json;
    expect(list.items!.length).toBeGreaterThan(1);
  });

  it('records a request once per key and replays it', async () => {
    const p = await paid();
    const body = { requestKey: 'same-key', amountFils: 300 };
    const first = (await ask(p, body).expect(201)).body as Json;
    expect(first.replayed).toBe(false);
    expect(first.refund!.status).toBe('REQUESTED');
    const again = (await ask(p, body).expect(200)).body as Json;
    expect(again.replayed).toBe(true);
    expect(again.refund!.id).toBe(first.refund!.id);
    const clash = (await ask(p, { ...body, amountFils: 301 }).expect(409))
      .body as Json;
    expect(clash.reason).toBe('request_key_reused');
  });

  it('refuses more than the verified credits and unknown input', async () => {
    const p = await paid();
    const over = (await ask(p, { amountFils: 1201 }).expect(409)).body as Json;
    expect(over.reason).toBe('exceeds_credits');
    await ask(p, { reason: 'BECAUSE' }).expect(400);
    await ask(p, { amountFils: 1.5 }).expect(400);
    await ask(p, { requestKey: ' bad key ' }).expect(400);
    await ask(p, { extra: true }).expect(400);
    const unpaid = await w.order();
    await ask(unpaid).expect(409);
    await w
      .post(
        '/staff/orders/KW-AAAA-AAAA/refunds',
        { requestKey: 'x', amountFils: 1, reason: 'PAYMENT_ERROR' },
        w.staff.finance,
      )
      .expect(404);
  });

  it('limits who may ask for a refund', async () => {
    const p = await paid();
    await ask(p, {}, 'sales').expect(403);
    await ask(
      p,
      { reason: 'SUPPLIER_SHORTAGE', amountFils: undefined },
      'sales',
    ).expect(409);
    await ask(p, {}, 'keeper').expect(403);
    await w
      .post(`/staff/orders/${p.reference}/refunds`, {}, undefined)
      .expect(401);
  });

  it('approves a refund under the threshold with Finance only', async () => {
    await setThreshold(100_000);
    const p = await paid();
    const { id, refund } = await created(p);
    expect(refund.ownerApprovalRequired).toBe(false);
    const own = (await finance(id, 'finance').expect(409)).body as Json;
    expect(own.reason).toBe('own_request');
    const done = (await finance(id).expect(200))
      .body as Json as unknown as Refund;
    expect(done.status).toBe('APPROVED_FINANCE');
    expect(done.approvals.map((a) => a.kind)).toEqual(['FINANCE']);
    const twice = (await finance(id).expect(409)).body as Json;
    expect(twice.reason).toBe('wrong_state');
    const early = (await owner(id).expect(409)).body as Json;
    expect(early.reason).toBe('wrong_state');
  });

  it('needs the Store Owner above the threshold', async () => {
    await setThreshold(100);
    const p = await paid();
    const { id, refund } = await created(p, { amountFils: 500 });
    expect(refund.ownerApprovalRequired).toBe(true);
    const mid = (await finance(id).expect(200))
      .body as Json as unknown as Refund;
    expect(mid.status).toBe('OWNER_APPROVAL_REQUIRED');
    await owner(id, 'finance2').expect(403);
    const done = (await owner(id).expect(200))
      .body as Json as unknown as Refund;
    expect(done.status).toBe('APPROVED_OWNER');
    await setThreshold(100_000);
  });

  it('runs the transfer and completes it with proof', async () => {
    await setThreshold(100_000);
    const p = await paid();
    const { id } = await created(p);
    await finance(id).expect(200);
    await run(id, { outcome: 'VERIFIED_COMPLETE', proof: proof() }).expect(409);
    const sent = (
      await run(id, {
        outcome: 'TRANSFER_SENT',
        walletCode: wallet,
        outboundReference: `OUT-${id.slice(0, 8)}`,
      }).expect(200)
    ).body as Json as unknown as Refund;
    expect(sent.status).toBe('TRANSFER_SENT');
    await run(id, { outcome: 'VERIFIED_COMPLETE' }).expect(400);
    const files = w.store.files.size;
    const done = (
      await run(id, { outcome: 'VERIFIED_COMPLETE', proof: proof() }).expect(
        200,
      )
    ).body as Json as unknown as Refund;
    expect(done.status).toBe('VERIFIED_COMPLETE');
    expect(done.executions).toHaveLength(2);
    expect(done.executions[1].hasProof).toBe(true);
    expect(w.store.files.size).toBe(files + 1);
    const posted = await w.db.query(
      `SELECT amount_fils::text AS a FROM app.financial_postings WHERE refund_request_id = $1`,
      [id],
    );
    expect(posted.rows).toEqual([{ a: '-300' }]);
    const view = await w
      .get(
        `/staff/refunds/${id}/executions/${done.executions[1].id}/proof`,
        w.staff.finance,
      )
      .expect(200);
    expect(view.headers['content-type']).toMatch(/image\/png/);
    const audit = await w.db.query(
      `SELECT count(*)::int AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'refund.proof_view'`,
      [id],
    );
    expect(audit.rows[0].n).toBe(1);
    await run(id, { outcome: 'FAILED' }).expect(409);
    await w
      .get(
        `/staff/refunds/${id}/executions/${done.executions[1].id}/proof`,
        w.staff.sales,
      )
      .expect(403);
  });

  it('records one refund when the same request arrives six times at once', async () => {
    const p = await paid();
    const body = { requestKey: 'burst-key', amountFils: 300 };
    const all = await Promise.all(
      Array.from({ length: 6 }, () => ask(p, body)),
    );
    const codes = all.map((r) => r.status).sort((a, b) => a - b);
    expect(codes).toEqual([200, 200, 200, 200, 200, 201]);
    const ids = new Set(all.map((r) => (r.body as Json).refund!.id));
    expect(ids.size).toBe(1);
    const rows = await w.db.query(
      'SELECT count(*)::int AS n FROM app.refund_requests WHERE request_key = $1',
      ['burst-key'],
    );
    expect(rows.rows[0].n).toBe(1);
  });

  it('sends one transfer when the same execution arrives five times at once', async () => {
    await setThreshold(100_000);
    const p = await paid();
    const { id } = await created(p);
    await finance(id).expect(200);
    const outbound = `OUT-${randomBytes(6).toString('hex')}`;
    const all = await Promise.all(
      Array.from({ length: 5 }, () =>
        run(id, {
          outcome: 'TRANSFER_SENT',
          walletCode: wallet,
          outboundReference: outbound,
        }),
      ),
    );
    expect(all.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409, 409, 409, 409,
    ]);
    const rows = await w.db.query(
      'SELECT count(*)::int AS n FROM app.refund_executions WHERE request_id = $1',
      [id],
    );
    expect(rows.rows[0].n).toBe(1);
  });

  it('refuses a reused outbound reference and a bad wallet', async () => {
    const p = await paid();
    const a = await created(p);
    const b = await created(p, { amountFils: 200 });
    await finance(a.id).expect(200);
    await finance(b.id).expect(200);
    const reference = `DUP-${randomBytes(4).toString('hex')}`;
    await run(a.id, {
      outcome: 'TRANSFER_SENT',
      walletCode: wallet,
      outboundReference: reference,
    }).expect(200);
    const dup = (
      await run(b.id, {
        outcome: 'TRANSFER_SENT',
        walletCode: wallet,
        outboundReference: reference.toLowerCase(),
      }).expect(409)
    ).body as Json;
    expect(dup.reason).toBe('reference_reused');
    await run(b.id, {
      outcome: 'TRANSFER_SENT',
      walletCode: 'no-such-wallet',
      outboundReference: 'X1',
    }).expect(404);
    await run(b.id, { outcome: 'TRANSFER_SENT' }).expect(400);
    await run(b.id, {
      outcome: 'FAILED',
      walletCode: wallet,
      outboundReference: 'X2',
    }).expect(400);
  });

  it('frees the capacity when a refund fails', async () => {
    const p = await paid();
    const a = await created(p, { amountFils: 1200 });
    await ask(p, { amountFils: 1 }).expect(409);
    await finance(a.id).expect(200);
    const failed = (await run(a.id, { outcome: 'FAILED' }).expect(200))
      .body as Json as unknown as Refund;
    expect(failed.status).toBe('FAILED');
    await ask(p, { amountFils: 1200 }).expect(201);
  });

  it('lists refunds by status and by order', async () => {
    const p = await paid();
    const a = await created(p);
    const all = (
      await w.get('/staff/refunds?limit=100', w.staff.finance).expect(200)
    ).body as Json;
    expect(all.items!.some((r) => r.id === a.id)).toBe(true);
    const only = (
      await w.get('/staff/refunds?status=FAILED', w.staff.owner).expect(200)
    ).body as Json;
    expect(only.items!.every((r) => r.status === 'FAILED')).toBe(true);
    const mine = (
      await w
        .get(`/staff/orders/${p.reference}/refunds`, w.staff.finance)
        .expect(200)
    ).body as Json;
    expect(mine.items!.map((r) => r.id)).toEqual([a.id]);
    await w.get('/staff/refunds?status=NOPE', w.staff.finance).expect(400);
    await w.get('/staff/refunds?limit=0', w.staff.finance).expect(400);
    await w.get('/staff/refunds', w.staff.keeper).expect(403);
    await w.get('/staff/refunds').expect(401);
  });

  it('asks for a fresh second factor to approve and to execute', async () => {
    const p = await paid();
    const { id } = await created(p);
    const stale = await w.stale('finance2');
    const res = (
      await w
        .post(`/staff/refunds/${id}/finance-approval`, {}, stale)
        .expect(403)
    ).body as Json;
    expect(res.error).toBe('step_up_required');
    const staleRun = await w.stale('finance');
    await w
      .post(`/staff/refunds/${id}/executions`, { outcome: 'FAILED' }, staleRun)
      .expect(403);
  });
});
