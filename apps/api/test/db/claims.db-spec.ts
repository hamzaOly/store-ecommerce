import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import pg from 'pg';
import {
  ihdr,
  jpegBytes,
  pngBytes,
  pngChunk,
  pngFrom,
} from '../../src/images/image-fixtures.js';
import { PAYEE, World, type Placed } from './stage7-world.js';

type Json = {
  error?: string;
  reason?: string;
  id?: string;
  amountFils?: number;
  paymentStatus?: string;
  wallet?: { code: string; payee: string };
  items?: {
    id: string;
    hasReceipt: boolean;
    walletCode: string;
    customerReference: string | null;
  }[];
  hasReceipt?: boolean;
};

const b64 = (bytes: Buffer) => bytes.toString('base64');

function noisyPng(width: number, height: number): Buffer {
  const row = (): Buffer =>
    Buffer.concat([Buffer.from([0]), randomBytes(width)]);
  const raw = Buffer.concat(Array.from({ length: height }, row));
  return pngFrom([
    ihdr(width, height, 8, 0),
    pngChunk('IDAT', deflateSync(raw, { level: 0 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('payment instructions and claims (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('claimwallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const claimsUrl = (p: Placed) =>
    `/staff/finance/orders/${p.reference}/claims`;
  const instructionsUrl = (p: Placed) =>
    `/staff/finance/orders/${p.reference}/instructions-sent`;
  const confirmed = async () => {
    const p = await w.order();
    await w.confirmMessage(p);
    return p;
  };

  it('sends the instructions only after Finance confirmed the message and moves the order to awaiting transfer', async () => {
    const p = await w.order();
    const early = await w
      .post(instructionsUrl(p), { walletCode: wallet }, w.staff.finance)
      .expect(409);
    expect((early.body as Json).reason).toBe('message_not_confirmed');
    await w.confirmMessage(p);
    const res = (
      await w
        .post(instructionsUrl(p), { walletCode: wallet }, w.staff.finance)
        .expect(200)
    ).body as Json;
    expect(res).toMatchObject({
      amountFils: 1200,
      paymentStatus: 'AWAITING_TRANSFER',
    });
    expect(res.wallet).toMatchObject({ code: wallet, payee: PAYEE });
    expect(await w.paymentStatus(p.reference)).toBe('AWAITING_TRANSFER');
    const again = await w
      .post(instructionsUrl(p), { walletCode: wallet }, w.staff.finance)
      .expect(200);
    expect((again.body as Json).paymentStatus).toBe('AWAITING_TRANSFER');
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.instructions'`,
        [p.id],
      ),
    ).toBe(2);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE actor_id = $1 AND action = 'wallet.payee_view'`,
        [w.ids.finance],
      ),
    ).toBeGreaterThanOrEqual(2);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND details::text LIKE '%SYNTHETIC%'`,
        [p.id],
      ),
    ).toBe(0);
  });

  it('refuses instructions for bad wallets, bad bodies and the wrong state', async () => {
    const p = await confirmed();
    await w
      .post(
        instructionsUrl(p),
        { walletCode: `nowhere-${w.t}` },
        w.staff.finance,
      )
      .expect(404);
    const off = await w.wallet('offwallet');
    await w
      .post(
        '/staff/config/wallet-methods',
        { code: off, nameAr: 'م', nameEn: 'Off', active: false, payee: PAYEE },
        w.staff.owner,
      )
      .expect(201);
    expect(
      (
        (
          await w
            .post(instructionsUrl(p), { walletCode: off }, w.staff.finance)
            .expect(409)
        ).body as Json
      ).reason,
    ).toBe('wallet_inactive');
    for (const body of [
      {},
      { walletCode: 'UPPER' },
      { walletCode: 5 },
      { walletCode: wallet, extra: 1 },
    ]) {
      await w.post(instructionsUrl(p), body, w.staff.finance).expect(400);
    }
    await w
      .post(
        '/staff/finance/orders/KW-0000-0000/instructions-sent',
        { walletCode: wallet },
        w.staff.finance,
      )
      .expect(404);
    await w
      .post(
        claimsUrl(p),
        { walletCode: wallet, customerReference: 'REF-1' },
        w.staff.finance,
      )
      .expect(201);
    expect(
      (
        (
          await w
            .post(instructionsUrl(p), { walletCode: wallet }, w.staff.finance)
            .expect(409)
        ).body as Json
      ).reason,
    ).toBe('payment_state');
    const closed = await confirmed();
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
      [closed.id],
    );
    expect(
      (
        (
          await w
            .post(
              instructionsUrl(closed),
              { walletCode: wallet },
              w.staff.finance,
            )
            .expect(409)
        ).body as Json
      ).reason,
    ).toBe('order_closed');
  });

  it('records a claim with a reference only and marks the order as claimed', async () => {
    const p = await confirmed();
    const res = (
      await w
        .post(
          claimsUrl(p),
          {
            walletCode: wallet,
            customerReference: 'CUST-REF-77',
            claimedAmountFils: 1200,
          },
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    expect(res).toMatchObject({ hasReceipt: false });
    expect(await w.paymentStatus(p.reference)).toBe(
      'CUSTOMER_CLAIMED_TRANSFER',
    );
    const row = await w.db.query<{
      claimed_amount_fils: string;
      customer_reference: string;
      recorded_by: string;
    }>(
      'SELECT claimed_amount_fils::text, customer_reference, recorded_by FROM app.transfer_claims WHERE order_id = $1',
      [p.id],
    );
    expect(row.rows[0]).toEqual({
      claimed_amount_fils: '1200',
      customer_reference: 'CUST-REF-77',
      recorded_by: w.ids.finance,
    });
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'payment.claim'`,
        [p.id],
      ),
    ).toBe(1);
    await w
      .post(
        claimsUrl(p),
        { walletCode: wallet, customerReference: 'CUST-REF-78' },
        w.staff.finance,
      )
      .expect(201);
    expect(await w.paymentStatus(p.reference)).toBe(
      'CUSTOMER_CLAIMED_TRANSFER',
    );
    const list = (await w.get(claimsUrl(p), w.staff.finance).expect(200))
      .body as Json;
    expect(list.items?.map((i) => i.customerReference)).toEqual([
      'CUST-REF-77',
      'CUST-REF-78',
    ]);
  });

  it('cleans, stores and serves a receipt image to staff only, with audit', async () => {
    const p = await confirmed();
    const text = pngChunk('tEXt', Buffer.from('Author\0SECRET-META'));
    const original = pngBytes(32, 32, [text]);
    const res = (
      await w
        .post(
          claimsUrl(p),
          { walletCode: wallet, receipt: { data: b64(original) } },
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    expect(res.hasReceipt).toBe(true);
    const row = await w.db.query<{
      receipt_object_key: string;
      receipt_sha256: Buffer;
      receipt_media_type: string;
      receipt_size_bytes: number;
    }>(
      'SELECT receipt_object_key, receipt_sha256, receipt_media_type, receipt_size_bytes FROM app.transfer_claims WHERE id = $1',
      [res.id],
    );
    const key = row.rows[0].receipt_object_key;
    expect(key).toMatch(new RegExp(`^evidence/${p.id}/[0-9a-f-]{36}\\.png$`));
    const stored = w.store.files.get(key) ?? Buffer.alloc(0);
    expect(stored.length).toBe(row.rows[0].receipt_size_bytes);
    expect(stored.includes(Buffer.from('SECRET-META'))).toBe(false);
    expect(row.rows[0].receipt_media_type).toBe('image/png');
    const { createHash } = await import('node:crypto');
    expect(
      row.rows[0].receipt_sha256.equals(
        createHash('sha256').update(stored).digest(),
      ),
    ).toBe(true);
    const file = await w
      .get(`${claimsUrl(p)}/${res.id}/receipt`, w.staff.finance)
      .expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(file.body as Buffer).equals(stored)).toBe(true);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = 'claim.receipt_view'`,
        [p.id],
      ),
    ).toBe(1);
    const jpeg = (
      await w
        .post(
          claimsUrl(p),
          { walletCode: wallet, receipt: { data: b64(jpegBytes(32, 32)) } },
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    const jpgRow = await w.db.query<{ k: string }>(
      'SELECT receipt_object_key AS k FROM app.transfer_claims WHERE id = $1',
      [jpeg.id],
    );
    expect(jpgRow.rows[0].k.endsWith('.jpg')).toBe(true);
    expect(
      (
        await w
          .get(`${claimsUrl(p)}/${jpeg.id}/receipt`, w.staff.finance)
          .expect(200)
      ).headers['content-type'],
    ).toBe('image/jpeg');
    const media = await w.db.query<{ m: string }>(
      'SELECT receipt_media_type AS m FROM app.transfer_claims WHERE id = $1',
      [jpeg.id],
    );
    expect(media.rows[0].m).toBe('image/jpeg');
    expect(file.headers['content-disposition']).toBe('inline');
  });

  it('takes a large receipt on the claim route and refuses unsafe files', async () => {
    const p = await confirmed();
    const big = noisyPng(300, 300);
    expect(big.length).toBeGreaterThan(16 * 1024);
    await w
      .post(
        claimsUrl(p),
        { walletCode: wallet, receipt: { data: b64(big) } },
        w.staff.finance,
      )
      .expect(201);
    const bad: [string, Buffer][] = [
      ['text', Buffer.from('not an image at all')],
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
      ['pdf', Buffer.from('%PDF-1.4 fake')],
      ['truncated', pngBytes(32, 32).subarray(0, 40)],
      ['trailing', Buffer.concat([pngBytes(32, 32), Buffer.from('tail')])],
      ['tiny', pngBytes(2, 2)],
    ];
    for (const [, bytes] of bad) {
      const res = await w
        .post(
          claimsUrl(p),
          { walletCode: wallet, receipt: { data: b64(bytes) } },
          w.staff.finance,
        )
        .expect(400);
      expect((res.body as Json).error).toBe('invalid_image');
    }
    w.verdict.value = 'REJECTED';
    try {
      await w
        .post(
          claimsUrl(p),
          { walletCode: wallet, receipt: { data: b64(pngBytes(32, 32)) } },
          w.staff.finance,
        )
        .expect(400);
    } finally {
      w.verdict.value = 'CLEAN';
    }
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.transfer_claims WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(1);
  });

  it('checks every claim value', async () => {
    const p = await confirmed();
    const png = b64(pngBytes(32, 32));
    for (const body of [
      { walletCode: wallet },
      { walletCode: wallet, customerReference: '' },
      { walletCode: wallet, customerReference: ' padded' },
      { walletCode: wallet, customerReference: 'padded ' },
      { walletCode: wallet, customerReference: 'x'.repeat(129) },
      { walletCode: wallet, customerReference: `a${String.fromCharCode(10)}b` },
      { walletCode: wallet, customerReference: 'ok', claimedAmountFils: 0 },
      { walletCode: wallet, customerReference: 'ok', claimedAmountFils: 1.5 },
      {
        walletCode: wallet,
        customerReference: 'ok',
        claimedAmountFils: 1_000_000_001,
      },
      { walletCode: wallet, customerReference: 'ok', claimedAmountFils: '5' },
      { walletCode: wallet, receipt: { data: 'not base64!!' } },
      { walletCode: wallet, receipt: { data: '' } },
      { walletCode: wallet, receipt: { data: png, extra: 1 } },
      { walletCode: wallet, receipt: 'x' },
      { walletCode: 'BAD', customerReference: 'ok' },
      { customerReference: 'ok' },
      { walletCode: wallet, customerReference: 'ok', extra: 1 },
    ]) {
      await w.post(claimsUrl(p), body, w.staff.finance).expect(400);
    }
    await w
      .post(
        claimsUrl(p),
        { walletCode: `nowhere-${w.t}`, customerReference: 'ok' },
        w.staff.finance,
      )
      .expect(404);
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.transfer_claims WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(0);
  });

  it('keeps claims to Finance, never leaks a receipt across orders and records a late claim after cancellation', async () => {
    const a = await confirmed();
    const b = await confirmed();
    const claim = (
      await w
        .post(
          claimsUrl(a),
          { walletCode: wallet, receipt: { data: b64(pngBytes(32, 32)) } },
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    await w
      .get(`${claimsUrl(b)}/${claim.id}/receipt`, w.staff.finance)
      .expect(404);
    await w
      .get(
        `${claimsUrl(a)}/00000000-0000-4000-8000-000000000000/receipt`,
        w.staff.finance,
      )
      .expect(404);
    await w.get(`${claimsUrl(a)}/nope/receipt`, w.staff.finance).expect(404);
    const noReceipt = (
      await w
        .post(
          claimsUrl(b),
          { walletCode: wallet, customerReference: 'R' },
          w.staff.finance,
        )
        .expect(201)
    ).body as Json;
    await w
      .get(`${claimsUrl(b)}/${noReceipt.id}/receipt`, w.staff.finance)
      .expect(404);
    for (const who of ['sales', 'keeper']) {
      await w.get(claimsUrl(a), w.staff[who]).expect(403);
      await w
        .post(
          claimsUrl(a),
          { walletCode: wallet, customerReference: 'X' },
          w.staff[who],
        )
        .expect(403);
      await w
        .post(instructionsUrl(a), { walletCode: wallet }, w.staff[who])
        .expect(403);
      await w
        .get(`${claimsUrl(a)}/${claim.id}/receipt`, w.staff[who])
        .expect(403);
    }
    await w.get(claimsUrl(a)).expect(401);
    await w.get(claimsUrl(a), a.who.cookie).expect(401);
    expect(
      (
        (
          await w
            .post(
              claimsUrl(a),
              { walletCode: wallet, customerReference: 'X' },
              w.staff.owner,
            )
            .expect(403)
        ).body as Json
      ).error,
    ).toBe('forbidden');
    await w
      .post(instructionsUrl(b), { walletCode: wallet }, w.staff.owner)
      .expect(409);
    const late = await confirmed();
    await w.db.query(
      `UPDATE app.orders SET status = 'CANCELLED' WHERE id = $1`,
      [late.id],
    );
    await w
      .post(
        claimsUrl(late),
        { walletCode: wallet, customerReference: 'LATE' },
        w.staff.finance,
      )
      .expect(201);
    expect(await w.paymentStatus(late.reference)).toBe(
      'AWAITING_WALLET_INSTRUCTIONS',
    );
    const closed = await confirmed();
    await w.db.query(`UPDATE app.orders SET status = 'CLOSED' WHERE id = $1`, [
      closed.id,
    ]);
    expect(
      (
        (
          await w
            .post(
              claimsUrl(closed),
              { walletCode: wallet, customerReference: 'Z' },
              w.staff.finance,
            )
            .expect(409)
        ).body as Json
      ).reason,
    ).toBe('order_closed');
    const review = await confirmed();
    await w.db.query(
      `UPDATE app.orders SET payment_status = 'FINANCE_REVIEW' WHERE id = $1`,
      [review.id],
    );
    await w
      .post(
        claimsUrl(review),
        { walletCode: wallet, customerReference: 'Y' },
        w.staff.finance,
      )
      .expect(201);
    expect(await w.paymentStatus(review.reference)).toBe('FINANCE_REVIEW');
  });

  it('reports a store that is not configured as unavailable', async () => {
    const p = await confirmed();
    const original = w.store.put.bind(w.store);
    const { ImagesUnavailableError } =
      await import('../../src/images/image-store.js');
    w.store.put = () => Promise.reject(new ImagesUnavailableError());
    try {
      const res = await w
        .post(
          claimsUrl(p),
          { walletCode: wallet, receipt: { data: b64(pngBytes(32, 32)) } },
          w.staff.finance,
        )
        .expect(503);
      expect((res.body as Json).error).toBe('evidence_unavailable');
    } finally {
      w.store.put = original;
    }
    expect(
      await w.count(
        'SELECT count(*) AS n FROM app.transfer_claims WHERE order_id = $1',
        [p.id],
      ),
    ).toBe(0);
  });
});

describe('payment status authority (db)', () => {
  const connect = (user: string, secret: string) =>
    new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user,
      password: readFileSync(`/run/secrets/${secret}`, 'utf8').trim(),
    });
  const w = new World();
  const app = connect('store_app', 'pg_app_password');

  beforeAll(async () => {
    await w.start();
    await app.connect();
  });
  afterAll(async () => {
    await app.end();
    await w.stop();
  });

  it('lets only an active Finance actor change a payment status', async () => {
    const p = await w.order();
    const set = (actor: string | null) =>
      app.query('BEGIN').then(async () => {
        await app.query(`SELECT set_config('app.actor_id', $1, true)`, [
          actor ?? '',
        ]);
        try {
          await app.query(
            `UPDATE app.orders SET payment_status = 'AWAITING_TRANSFER' WHERE id = $1`,
            [p.id],
          );
          await app.query('ROLLBACK');
          return 'allowed';
        } catch (error) {
          await app.query('ROLLBACK');
          return (error as { code?: string }).code ?? 'error';
        }
      });
    expect(await set(null)).toBe('42501');
    expect(await set(p.who.id)).toBe('42501');
    expect(await set(w.ids.sales)).toBe('42501');
    expect(await set(w.ids.owner)).toBe('42501');
    expect(await set(w.ids.finance)).toBe('allowed');
    await w.db
      .query(
        `UPDATE app.user_roles SET revoked_at = now(), revoked_by = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
        [w.ids.finance2, w.ids.owner],
      )
      .catch(() => undefined);
  });
});
