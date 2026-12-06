import { World, type Placed } from './stage7-world.js';

type Item = {
  id: string;
  occurredAt: string;
  actorKind: string;
  actorId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  result: string;
  correlationId: string;
  details: Record<string, unknown>;
};
type Event = {
  id: string;
  eventType: string;
  severity: string;
  subjectUserId: string | null;
  networkRecorded: boolean;
  details: Record<string, unknown>;
};
type Page<T> = {
  items: T[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

function fields(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      out.push(cell);
      cell = '';
    } else {
      cell += c;
    }
  }
  out.push(cell);
  return out;
}

describe('audit and security event reads (db)', () => {
  const w = new World();
  let placed: Placed;

  beforeAll(async () => {
    await w.start();
    const wallet = await w.wallet('audwallet');
    placed = await w.order();
    await w.confirmMessage(placed);
    await w.credit(placed, wallet, 1200).expect(201);
    await w.get('/staff/security-events', w.staff.sales).expect(403);
  });
  afterAll(async () => {
    await w.db.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [w.staffIds],
    );
    await w.db.query('DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [
      w.staffIds,
    ]);
    await w.stop();
  });

  const logs = async (as: string, query = '', status = 200) =>
    (await w.get(`/staff/audit-logs${query}`, w.staff[as]).expect(status))
      .body as Page<Item>;
  const forOrder = (as: string, extra = '') =>
    logs(as, `?entityId=${placed.id}&limit=100${extra}`);

  it('shows the Store Owner every event of an order', async () => {
    const page = await forOrder('owner');
    const actions = page.items.map((i) => i.action);
    expect(actions).toEqual(
      expect.arrayContaining(['create', 'payment.verified']),
    );
    expect(page.items.every((i) => i.entityId === placed.id)).toBe(true);
  });

  it('shows Finance only payment and refund events', async () => {
    const page = await forOrder('finance');
    const actions = page.items.map((i) => i.action);
    expect(actions).toContain('payment.verified');
    expect(actions).not.toContain('create');
    expect(
      page.items.every((i) =>
        /^(payment|claim|refund|wallet)\./.test(i.action),
      ),
    ).toBe(true);
    const owner = await forOrder('owner');
    expect(owner.items.length).toBeGreaterThan(page.items.length);
  });

  it('hides Finance every event outside the payment and refund list', async () => {
    const mine = await logs(
      'finance',
      '?entityType=user_role&action=role.grant&limit=100',
    );
    expect(mine.items).toEqual([]);
    const all = await logs(
      'owner',
      '?entityType=user_role&action=role.grant&limit=100',
    );
    expect(all.items.length).toBeGreaterThan(0);
    const wallets = await logs('finance', '?action=wallet.create');
    expect(wallets.items).toEqual([]);
    expect(
      (await logs('owner', '?action=wallet.create')).items.length,
    ).toBeGreaterThan(0);
  });

  it('refuses Sales, the warehouse keeper and anyone without a session', async () => {
    await w.get('/staff/audit-logs', w.staff.sales).expect(403);
    await w.get('/staff/audit-logs', w.staff.keeper).expect(403);
    await w.get('/staff/audit-logs').expect(401);
    await w.get('/staff/security-events', w.staff.sales).expect(403);
    await w.get('/staff/security-events', w.staff.keeper).expect(403);
    await w.get('/staff/security-events').expect(401);
  });

  it('filters by action, result, actor and day, newest first', async () => {
    const verified = await logs(
      'owner',
      `?action=payment.verified&entityId=${placed.id}`,
    );
    expect(verified.items).toHaveLength(1);
    const row = verified.items[0];
    expect(row.result).toBe('SUCCEEDED');
    expect(row.actorKind).toBe('USER');
    const byActor = await logs(
      'owner',
      `?actorId=${row.actorId}&entityId=${placed.id}`,
    );
    expect(byActor.items.every((i) => i.actorId === row.actorId)).toBe(true);
    expect(
      (await logs('owner', `?result=DENIED&entityId=${placed.id}`)).items,
    ).toEqual([]);
    const today = row.occurredAt.slice(0, 10);
    const tomorrow = new Date(Date.parse(today) + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(
      (await logs('owner', `?from=${tomorrow}&entityId=${placed.id}`)).items,
    ).toEqual([]);
    const times = (await forOrder('owner')).items.map((i) => i.occurredAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('pages the results and reports whether more remain', async () => {
    const first = await logs('owner', `?entityId=${placed.id}&limit=1`);
    expect(first.items).toHaveLength(1);
    expect(first.hasMore).toBe(true);
    const second = await logs(
      'owner',
      `?entityId=${placed.id}&limit=1&offset=1`,
    );
    expect(second.items[0].id).not.toBe(first.items[0].id);
    const all = await forOrder('owner');
    const last = await logs(
      'owner',
      `?entityId=${placed.id}&limit=1&offset=${all.items.length - 1}`,
    );
    expect(last.hasMore).toBe(false);
  });

  it('rejects malformed queries', async () => {
    for (const query of [
      '?limit=101',
      '?limit=0',
      '?offset=-1',
      '?from=2026-02-30',
      '?entityType=Order',
      '?entityId=1',
      '?result=MAYBE',
      '?unknown=1',
    ]) {
      await logs('owner', query, 400);
    }
  });

  it('shows the security events to the Store Owner only, without the network value', async () => {
    const res = (
      await w
        .get(
          `/staff/security-events?eventType=authz.denied&subjectUserId=${w.ids.sales}`,
          w.staff.owner,
        )
        .expect(200)
    ).body as Page<Event>;
    expect(res.items.length).toBeGreaterThan(0);
    const event = res.items[0];
    expect(event.eventType).toBe('authz.denied');
    expect(event.subjectUserId).toBe(w.ids.sales);
    expect(typeof event.networkRecorded).toBe('boolean');
    expect(Object.keys(event)).not.toContain('networkFingerprint');
    const none = [
      `severity=CRITICAL&subjectUserId=${w.ids.sales}`,
      `from=2099-01-01&subjectUserId=${w.ids.sales}`,
    ];
    for (const query of none) {
      const empty = (
        await w
          .get(`/staff/security-events?${query}`, w.staff.owner)
          .expect(200)
      ).body as Page<Event>;
      expect(empty.items).toEqual([]);
    }
    await w.get('/staff/security-events', w.staff.finance).expect(403);
    await w
      .get('/staff/security-events?severity=LOW', w.staff.owner)
      .expect(400);
  });

  it('tells each staff session its role families and permissions', async () => {
    type Session = { roleFamilies: string[]; permissions: string[] };
    const read = async (as: string) =>
      (await w.get('/staff/auth/session', w.staff[as]).expect(200))
        .body as Session;
    const owner = await read('owner');
    expect(owner.roleFamilies).toContain('STORE_OWNER');
    expect(owner.permissions).toContain('audit:read_all');
    const finance = await read('finance');
    expect(finance.roleFamilies).toContain('FINANCE');
    expect(finance.permissions).toContain('audit:read_finance');
    expect(finance.permissions).not.toContain('audit:read_all');
    const sales = await read('sales');
    expect(sales.roleFamilies).not.toContain('STORE_OWNER');
    expect(sales.permissions).not.toContain('audit:read_finance');
    expect(sales.permissions).not.toContain('audit:read_all');
  });

  it('refuses every write to the audit routes', async () => {
    await w.post('/staff/audit-logs', {}, w.staff.owner).expect(404);
    await w.post('/staff/security-events', {}, w.staff.owner).expect(404);
  });

  const today = () => new Date().toISOString().slice(0, 10);
  const yesterday = () =>
    new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const tomorrow = () =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const exportUrl = (extra = '') =>
    `/staff/audit-logs.csv?from=${yesterday()}&to=${tomorrow()}${extra}`;

  it('exports the audit log as CSV for the Store Owner and records the export', async () => {
    const res = await w
      .get(exportUrl(`&entityId=${placed.id}`), w.staff.owner)
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('audit.csv');
    const lines = res.text.trimEnd().split('\n');
    expect(lines[0]).toBe(
      'id,occurred_at,actor_kind,actor_id,entity_type,entity_id,action,result,correlation_id,details',
    );
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines.slice(1)) {
      const cells = fields(line);
      expect(cells).toHaveLength(10);
      expect(() => JSON.parse(cells[9])).not.toThrow();
    }
    expect(res.text).toContain('payment.verified');
    expect(res.text.split('\n').every((l) => !l.startsWith('='))).toBe(true);
    const recorded = await w.db.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM app.audit_logs WHERE actor_id = $1 AND action = 'report.export' AND details->>'report' = 'audit_logs' ORDER BY occurred_at DESC LIMIT 1`,
      [w.ids.owner],
    );
    expect(recorded.rows[0].details).toMatchObject({
      report: 'audit_logs',
      from: yesterday(),
      to: tomorrow(),
      rows: lines.length - 1,
    });
  });

  it('exports only for the Store Owner', async () => {
    for (const as of ['finance', 'sales', 'keeper']) {
      await w.get(exportUrl(), w.staff[as]).expect(403);
    }
    await w.get(exportUrl()).expect(401);
  });

  it('needs a whole window and takes no paging for an export', async () => {
    for (const query of [
      '/staff/audit-logs.csv',
      `/staff/audit-logs.csv?from=${today()}`,
      `${exportUrl()}&limit=5`,
      `${exportUrl()}&offset=5`,
      '/staff/audit-logs.csv?from=2024-01-01&to=2026-12-05',
    ]) {
      await w.get(query, w.staff.owner).expect(400);
    }
  });

  it('refuses an export of more than ten thousand rows instead of cutting it', async () => {
    await w.db.query(
      `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id)
       SELECT 'SERVICE', NULL, 'order', gen_random_uuid(), 'probe', 'SUCCEEDED', gen_random_uuid() FROM generate_series(1, 10001)`,
    );
    try {
      const res = await w.get(exportUrl(), w.staff.owner).expect(422);
      expect((res.body as { error: string }).error).toBe('range_too_large');
      await w.get(exportUrl('&entityType=refund'), w.staff.owner).expect(200);
    } finally {
      await w.db.query(`DELETE FROM app.audit_logs WHERE action = 'probe'`);
    }
  });
});
