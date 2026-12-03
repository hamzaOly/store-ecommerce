import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { ORIGIN, World } from './stage7-world.js';

describe('limits on the money paths (db)', () => {
  const w = new World(true);

  beforeAll(async () => {
    await w.start();
  });
  afterAll(async () => {
    await w.stop();
  });

  const burst = async (
    send: () => Promise<{ status: number }>,
    times: number,
  ): Promise<number[]> => {
    const out: number[] = [];
    for (let i = 0; i < times; i += 1) {
      out.push((await send()).status);
    }
    return out;
  };

  it('limits checkout per customer and leaves other customers alone', async () => {
    const a = await w.customer();
    const b = await w.customer();
    const send = (who: { cookie: string }) => () =>
      w.post('/checkout', {}, who.cookie);
    const first = await burst(send(a), 10);
    expect(first.every((s) => s === 400)).toBe(true);
    const over = await w.post('/checkout', {}, a.cookie);
    expect(over.status).toBe(429);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect(over.body).toEqual({ error: 'rate_limited' });
    expect((await w.post('/checkout', {}, b.cookie)).status).toBe(400);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.security_events WHERE event_type = 'rate_limit.exceeded' AND subject_user_id = $1`,
        [a.id],
      ),
    ).toBe(1);
  });

  it('limits the chat link per customer', async () => {
    const a = await w.customer();
    const path = '/orders/KW-0000-0000/chat-link-opened';
    const first = await burst(() => w.post(path, {}, a.cookie), 30);
    expect(first.every((s) => s === 404)).toBe(true);
    expect((await w.post(path, {}, a.cookie)).status).toBe(429);
    const b = await w.customer();
    expect((await w.post(path, {}, b.cookie)).status).toBe(404);
  });

  it('limits Finance writes per actor and not per network', async () => {
    const path = '/staff/finance/orders/KW-0000-0000/underpayment-notice';
    const first = await burst(() => w.post(path, {}, w.staff.finance), 30);
    expect(first.every((s) => s === 404)).toBe(true);
    const over = await w.post(path, {}, w.staff.finance);
    expect(over.status).toBe(429);
    expect(over.body).toEqual({ error: 'rate_limited' });
    expect((await w.post(path, {}, w.staff.finance2)).status).toBe(404);
    expect((await w.get('/staff/finance/orders', w.staff.finance)).status).toBe(
      200,
    );
  });

  it('limits claims and instructions with the same actor budget', async () => {
    const claims = '/staff/finance/orders/KW-0000-0000/claims';
    const instructions = '/staff/finance/orders/KW-0000-0000/instructions-sent';
    let refusedAt = 0;
    for (let i = 1; i <= 40 && refusedAt === 0; i += 1) {
      const res = await w.post(
        i % 2 === 0 ? claims : instructions,
        {},
        w.staff.finance2,
      );
      if (res.status === 429) {
        refusedAt = i;
      }
    }
    expect(refusedAt).toBeGreaterThanOrEqual(29);
    expect(refusedAt).toBeLessThanOrEqual(31);
    expect((await w.post(claims, {}, w.staff.finance2)).status).toBe(429);
    expect((await w.post(instructions, {}, w.staff.finance2)).status).toBe(429);
  });

  it('limits supplier routes per actor and keeps them apart from Sales links', async () => {
    const path = '/staff/suppliers/orders/KW-0000-0000/checks';
    let refusedAt = 0;
    for (let i = 1; i <= 40 && refusedAt === 0; i += 1) {
      if ((await w.post(path, {}, w.staff.sales)).status === 429) {
        refusedAt = i;
      }
    }
    expect(refusedAt).toBe(31);
    const keeper = await burst(() => w.post(path, {}, w.staff.keeper), 35);
    expect(keeper.every((s) => s === 403)).toBe(true);
  });

  it('counts Sales link opens apart from Finance writes', async () => {
    const path = '/staff/finance/orders/KW-0000-0000/sales-link-opened';
    const first = await burst(() => w.post(path, {}, w.staff.sales), 30);
    expect(first.every((s) => s === 404)).toBe(true);
    expect((await w.post(path, {}, w.staff.sales)).status).toBe(429);
  });

  it('does not count a refused staff member', async () => {
    const path = '/staff/finance/orders/KW-0000-0000/cancel';
    const refused = await burst(() => w.post(path, {}, w.staff.keeper), 40);
    expect(refused.every((s) => s === 403)).toBe(true);
  });

  it('limits cart writes per cart token and per customer', async () => {
    const variant = randomUUID();
    const token = 'a'.repeat(32);
    const put = (cookie: string) => () =>
      request(w.app.getHttpServer())
        .put(`/cart/items/${variant}`)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .set('Cookie', cookie)
        .send(JSON.stringify({ quantity: 1 }));
    const first = await burst(put(`__Host-store_cart=${token}`), 60);
    expect(first.every((s) => s !== 429)).toBe(true);
    expect((await put(`__Host-store_cart=${token}`)()).status).toBe(429);
    const other = 'b'.repeat(32);
    expect((await put(`__Host-store_cart=${other}`)()).status).not.toBe(429);
    const c = await w.customer();
    const signed = await burst(put(c.cookie), 60);
    expect(signed.every((s) => s !== 429)).toBe(true);
    expect((await put(c.cookie)()).status).toBe(429);
  });

  it('leaves the global limit for routes without a bucket', async () => {
    const res = await w.get('/payment-methods');
    expect(res.status).toBe(200);
    expect(res.headers['retry-after']).toBeUndefined();
  });
});
