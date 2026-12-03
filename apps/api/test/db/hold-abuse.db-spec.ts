import { randomBytes } from 'node:crypto';
import { World, type Who } from './stage7-world.js';

type Json = { error?: string; retryAfterSeconds?: number };

describe('stock hoarding limit at checkout (db)', () => {
  const w = new World();

  beforeAll(async () => {
    await w.start();
  });
  afterAll(async () => {
    await w.stop();
  });

  const place = async (who: Who, key = randomBytes(12).toString('hex')) => {
    const v = await w.variant('WAREHOUSE', 600, 50);
    const found = await w.db.query<{ id: string }>(
      'SELECT id FROM app.carts WHERE user_id = $1',
      [who.id],
    );
    const cart =
      found.rows[0]?.id ??
      (await w.one(
        'INSERT INTO app.carts (user_id, updated_at) VALUES ($1, now()) RETURNING id',
        [who.id],
      ));
    await w.db.query(
      'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 1, now())',
      [cart, v.id],
    );
    const res = await w.post(
      '/checkout',
      { checkoutKey: key, deliveryMethod: 'PICKUP', consent: true },
      who.cookie,
    );
    return { res, key };
  };
  const placed = async (who: Who, count: number) => {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const { res } = await place(who);
      expect(res.status).toBe(201);
      ids.push(
        await w.orderId(
          (res.body as { order: { reference: string } }).order.reference,
        ),
      );
    }
    return ids;
  };
  const releaseAll = async (ids: string[]) => {
    const at = await w.db.query<{ at: Date }>(
      `SELECT max(r.expires_at) AS at FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
        WHERE a.order_id = ANY($1)`,
      [ids],
    );
    await w.sweeper.releaseDue(new Date(at.rows[0].at.getTime() + 1000));
  };
  const released = (ids: string[]) =>
    w.count(
      `SELECT count(DISTINCT a.order_id) AS n FROM app.stock_reservations r
         JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
        WHERE a.order_id = ANY($1) AND r.status = 'RELEASED'`,
      [ids],
    );

  it('pauses checkout after five released holds without a message', async () => {
    const who = await w.customer();
    const ids = await placed(who, 5);
    await releaseAll(ids);
    expect(await released(ids)).toBe(5);
    const { res } = await place(who);
    expect(res.status).toBe(429);
    const body = res.body as Json;
    expect(body.error).toBe('checkout_paused');
    expect(body.retryAfterSeconds).toBeGreaterThan(86_000);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(86_400);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.security_events WHERE event_type = 'checkout.paused' AND subject_user_id = $1`,
        [who.id],
      ),
    ).toBe(1);
    expect(
      await w.count('SELECT count(*) AS n FROM app.orders WHERE user_id = $1', [
        who.id,
      ]),
    ).toBe(5);
    const other = await w.customer();
    expect((await place(other)).res.status).toBe(201);
  });

  it('allows four, replays an old key and counts only the window', async () => {
    const who = await w.customer();
    const first = await place(who);
    expect(first.res.status).toBe(201);
    const ids = [
      await w.orderId(
        (first.res.body as { order: { reference: string } }).order.reference,
      ),
      ...(await placed(who, 3)),
    ];
    await releaseAll(ids);
    const fifth = await place(who);
    expect(fifth.res.status).toBe(201);
    ids.push(
      await w.orderId(
        (fifth.res.body as { order: { reference: string } }).order.reference,
      ),
    );
    await releaseAll(ids);
    expect((await place(who)).res.status).toBe(429);
    const replay = await w.post(
      '/checkout',
      { checkoutKey: first.key, deliveryMethod: 'PICKUP', consent: true },
      who.cookie,
    );
    expect(replay.status).toBe(200);
    await w.db.query(
      `UPDATE app.stock_reservations r SET updated_at = now() - interval '25 hours'
         FROM app.fulfillment_allocations a
        WHERE a.id = r.allocation_id AND a.order_id = ANY($1)`,
      [ids.slice(0, 2)],
    );
    expect((await place(who)).res.status).toBe(201);
  });

  it('does not count orders that got a message or are still held', async () => {
    const who = await w.customer();
    const ids = await placed(who, 7);
    for (const id of ids.slice(0, 3)) {
      const ref = await w.db.query<{ reference: string }>(
        'SELECT reference FROM app.orders WHERE id = $1',
        [id],
      );
      await w.confirmMessage({
        reference: ref.rows[0].reference,
        who,
        id,
        createdAt: new Date(),
      });
    }
    await releaseAll(ids);
    expect(await released(ids)).toBe(4);
    expect((await place(who)).res.status).toBe(201);
  });
  it('waits for the fifth newest release, not the oldest', async () => {
    const who = await w.customer();
    const ids = await placed(who, 6);
    await releaseAll(ids);
    const hours = [1, 2, 3, 4, 5, 23];
    for (const [n, id] of ids.entries()) {
      await w.db.query(
        `UPDATE app.stock_reservations r SET updated_at = now() - ($2::int * interval '1 hour')
           FROM app.fulfillment_allocations a
          WHERE a.id = r.allocation_id AND a.order_id = $1`,
        [id, hours[n]],
      );
    }
    const body = (await place(who)).res.body as Json;
    expect(body.retryAfterSeconds).toBeGreaterThan(19 * 3600 - 120);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(19 * 3600);
  });

  it('counts only orders still waiting and a message that matched', async () => {
    const who = await w.customer();
    const ids = await placed(who, 6);
    await releaseAll(ids);
    await w.db.query(
      `UPDATE app.orders SET payment_status = 'CUSTOMER_CLAIMED_TRANSFER' WHERE id = $1`,
      [ids[0]],
    );
    expect((await place(who)).res.status).toBe(429);
    await w.db.query(
      `UPDATE app.orders SET payment_status = 'CUSTOMER_CLAIMED_TRANSFER' WHERE id = $1`,
      [ids[1]],
    );
    expect((await place(who)).res.status).toBe(201);
    await w.db.query(`SELECT set_config('app.actor_id', $1, false)`, [
      w.ids.finance,
    ]);
    const again = await w.customer();
    const more = await placed(again, 5);
    await releaseAll(more);
    await w.db.query(
      `INSERT INTO app.message_receipt_confirmations (order_id, sender_phone_matched, confirmed_by) VALUES ($1, false, $2)`,
      [more[0], w.ids.finance],
    );
    expect((await place(again)).res.status).toBe(429);
    await w.db.query(
      `INSERT INTO app.message_receipt_confirmations (order_id, sender_phone_matched, confirmed_by) VALUES ($1, true, $2)`,
      [more[1], w.ids.finance],
    );
    expect((await place(again)).res.status).toBe(201);
    await w.db.query(`SELECT set_config('app.actor_id', $1, false)`, [w.admin]);
  });
});
