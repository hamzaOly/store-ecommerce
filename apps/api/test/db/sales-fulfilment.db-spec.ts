import { World, type Placed } from './stage7-world.js';

type Json = { reason?: string; fulfillmentStatus?: string };

describe('Sales fulfilment steps (db)', () => {
  const w = new World();
  let wallet = '';

  beforeAll(async () => {
    await w.start();
    wallet = await w.wallet('sfwallet');
  });
  afterAll(async () => {
    await w.stop();
  });

  const paid = async (
    options: { delivery?: boolean; mode?: 'WAREHOUSE' | 'DROPSHIPPING' } = {},
  ) => {
    const p = await w.order(2, {
      mode: options.mode ?? 'WAREHOUSE',
      delivery: options.delivery,
    });
    await w.confirmMessage(p);
    const total = (
      await w.db.query<{ total: number }>(
        `SELECT products_total_fils AS total FROM app.order_versions WHERE order_id = $1 ORDER BY version_number DESC LIMIT 1`,
        [p.id],
      )
    ).rows[0].total;
    await w.credit(p, wallet, Number(total)).expect(201);
    return p;
  };
  const step = (p: Placed, name: string, as = 'sales') =>
    w.post(`/staff/sales/orders/${p.reference}/${name}`, {}, w.staff[as]);
  const fulfilment = async (p: Placed) =>
    (
      await w.db.query<{ s: string }>(
        'SELECT fulfillment_status::text AS s FROM app.orders WHERE id = $1',
        [p.id],
      )
    ).rows[0].s;
  const stock = async (inventory: string | null) =>
    (
      await w.db.query<{ on_hand: number; reserved: number }>(
        'SELECT on_hand, reserved FROM app.inventory WHERE id = $1',
        [inventory],
      )
    ).rows[0];
  const audits = (p: Placed, action: string) =>
    w.count(
      `SELECT count(*) AS n FROM app.audit_logs WHERE entity_id = $1 AND action = $2`,
      [p.id, action],
    );
  const shipments = (p: Placed) =>
    w.db.query<{ status: string; carrier: string | null; items: number }>(
      `SELECT s.status::text AS status, s.carrier_name AS carrier,
              (SELECT count(*)::int FROM app.shipment_items i WHERE i.shipment_id = s.id) AS items
         FROM app.shipments s WHERE s.order_id = $1`,
      [p.id],
    );
  const asActor = async (actor: string, sql: string, params: unknown[]) => {
    await w.db.query('BEGIN');
    try {
      await w.db.query(`SELECT set_config('app.actor_id', $1, true)`, [actor]);
      await w.db.query(sql, params);
      await w.db.query('COMMIT');
      return null;
    } catch (error) {
      await w.db.query('ROLLBACK');
      return (error as { code?: string }).code ?? 'error';
    }
  };

  it('takes a pickup order from prepared to handed to the customer and deducts the stock once', async () => {
    const p = await paid();
    const inv = p.inventory;
    expect(await stock(inv)).toEqual({ on_hand: 50, reserved: 2 });
    expect(
      ((await step(p, 'prepared').expect(200)).body as Json).fulfillmentStatus,
    ).toBe('READY_FOR_PICKUP');
    expect(await stock(inv)).toEqual({ on_hand: 50, reserved: 2 });
    expect(
      ((await step(p, 'out').expect(200)).body as Json).fulfillmentStatus,
    ).toBe('DELIVERED');
    expect(await stock(inv)).toEqual({ on_hand: 48, reserved: 0 });
    expect((await shipments(p)).rows).toEqual([
      { status: 'DELIVERED', carrier: null, items: 1 },
    ]);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.stock_reservations r JOIN app.fulfillment_allocations a ON a.id = r.allocation_id
          WHERE a.order_id = $1 AND r.status = 'CONFIRMED'`,
        [p.id],
      ),
    ).toBe(1);
    const late = await step(p, 'delivered').expect(409);
    expect((late.body as Json).reason).toBe('wrong_step');
    expect(await audits(p, 'fulfilment.prepared')).toBe(1);
    expect(await audits(p, 'fulfilment.out')).toBe(1);
    expect(await audits(p, 'fulfilment.delivered')).toBe(0);
  });

  it('takes a delivery order through handed to delivery and arrived with no carrier', async () => {
    const p = await paid({ delivery: true });
    const inv = p.inventory;
    await step(p, 'prepared').expect(200);
    expect(await fulfilment(p)).toBe('READY_FOR_DELIVERY');
    await step(p, 'out', 'owner').expect(200);
    expect(await fulfilment(p)).toBe('HANDED_OFF');
    expect((await shipments(p)).rows).toEqual([
      { status: 'HANDED_OFF', carrier: null, items: 1 },
    ]);
    expect(await stock(inv)).toEqual({ on_hand: 48, reserved: 0 });
    await step(p, 'delivered').expect(200);
    expect(await fulfilment(p)).toBe('DELIVERED');
    expect((await shipments(p)).rows[0].status).toBe('DELIVERED');
    expect(await audits(p, 'fulfilment.delivered')).toBe(1);
    expect(await stock(inv)).toEqual({ on_hand: 48, reserved: 0 });
  });

  it('refuses steps out of order and on unpaid orders', async () => {
    const p = await paid({ delivery: true });
    for (const name of ['out', 'delivered']) {
      const res = await step(p, name).expect(409);
      expect((res.body as Json).reason).toBe('wrong_step');
    }
    await step(p, 'prepared').expect(200);
    expect(((await step(p, 'prepared').expect(409)).body as Json).reason).toBe(
      'wrong_step',
    );
    expect(((await step(p, 'delivered').expect(409)).body as Json).reason).toBe(
      'wrong_step',
    );
    expect(await fulfilment(p)).toBe('READY_FOR_DELIVERY');
    expect((await shipments(p)).rows).toEqual([]);

    const unpaid = await w.order(2, { mode: 'WAREHOUSE' });
    for (const name of ['prepared', 'out', 'delivered']) {
      const res = await step(unpaid, name).expect(409);
      expect((res.body as Json).reason).toBe('not_paid');
    }
    await step({ ...unpaid, reference: 'KW-ZZZZ-ZZZZ' }, 'prepared').expect(
      404,
    );
  });

  it('refuses to hand out a supplier order before the goods are received and changes nothing', async () => {
    const p = await paid({ mode: 'DROPSHIPPING' });
    await step(p, 'prepared').expect(200);
    const res = await step(p, 'out').expect(409);
    expect((res.body as Json).reason).toBe('not_ready');
    expect(await fulfilment(p)).toBe('READY_FOR_PICKUP');
    expect((await shipments(p)).rows).toEqual([]);
    expect(await audits(p, 'fulfilment.out')).toBe(0);
  });

  it('lets only one of Sales and the owner record each step at the same time', async () => {
    const p = await paid();
    const inv = p.inventory;
    const prepared = await Promise.all([
      step(p, 'prepared'),
      step(p, 'prepared', 'owner'),
    ]);
    expect(prepared.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(
      (prepared.find((r) => r.status === 409)?.body as Json | undefined)
        ?.reason,
    ).toBe('wrong_step');
    const out = await Promise.all([step(p, 'out'), step(p, 'out', 'owner')]);
    expect(out.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await shipments(p)).rows).toHaveLength(1);
    expect(await stock(inv)).toEqual({ on_hand: 48, reserved: 0 });
    expect(await audits(p, 'fulfilment.prepared')).toBe(1);
    expect(await audits(p, 'fulfilment.out')).toBe(1);
  });

  it('refuses the Sales steps to Finance and the warehouse', async () => {
    const p = await paid();
    for (const as of ['finance', 'finance2', 'keeper']) {
      for (const name of ['prepared', 'out', 'delivered']) {
        await step(p, name, as).expect(403);
      }
    }
    expect(await fulfilment(p)).toBe('SALES_REVIEW');
  });

  it('enforces the steps in the database for direct writes', async () => {
    const p = await paid({ delivery: true });
    const set = (status: string) =>
      `UPDATE app.orders SET fulfillment_status = '${status}', updated_at = now() WHERE id = $1`;
    expect(
      await asActor(w.ids.finance, set('READY_FOR_DELIVERY'), [p.id]),
    ).toBe('42501');
    expect(await asActor(w.ids.sales, set('DELIVERED'), [p.id])).toBe('23514');
    expect(await asActor(w.ids.sales, set('READY_FOR_PICKUP'), [p.id])).toBe(
      '23514',
    );
    expect(
      await asActor(w.ids.sales, set('READY_FOR_DELIVERY'), [p.id]),
    ).toBeNull();
    expect(await asActor(w.ids.sales, set('SALES_REVIEW'), [p.id])).toBe(
      '23514',
    );
    const shipment = `INSERT INTO app.shipments (order_id, delivery_method, carrier_name, tracking_reference, created_by, updated_at)
                      VALUES ($1, 'DELIVERY', $2, $3, $4, now())`;
    expect(
      await asActor(w.ids.finance, shipment, [p.id, null, null, w.ids.finance]),
    ).toBe('42501');
    expect(
      await asActor(w.ids.sales, shipment, [p.id, null, 'TRK-1', w.ids.sales]),
    ).toBe('23514');
    expect(
      await asActor(w.ids.owner, shipment, [p.id, null, null, w.ids.owner]),
    ).toBeNull();
    expect(
      await asActor(w.ids.sales, shipment, [
        p.id,
        'Synthetic carrier',
        `TRK-${w.t}`,
        w.ids.sales,
      ]),
    ).toBeNull();
    expect(await fulfilment(p)).toBe('READY_FOR_DELIVERY');
  });
});
