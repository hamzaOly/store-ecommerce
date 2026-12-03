import { World } from './stage7-world.js';

describe('session network and limits (db)', () => {
  const w = new World();

  beforeAll(async () => {
    await w.start();
  });
  afterAll(async () => {
    await w.stop();
  });

  const events = (type: string, user: string) =>
    w.count(
      'SELECT count(*) AS n FROM app.security_events WHERE event_type = $1 AND subject_user_id = $2',
      [type, user],
    );
  const active = (user: string, audience: string) =>
    w.count(
      `SELECT count(*) AS n FROM app.user_sessions WHERE user_id = $1 AND audience = $2::app.session_audience AND revoked_at IS NULL`,
      [user, audience],
    );
  const customerSession = async (network: string, id?: string) => {
    const who = id === undefined ? await w.customer() : { id };
    return {
      id: who.id,
      issued: await w.sessions.create({
        userId: who.id,
        audience: 'CUSTOMER',
        strength: 'PHONE_OTP',
        network,
      }),
    };
  };

  it('records a network change once per change and keeps the customer in', async () => {
    const { id, issued } = await customerSession('10.0.0.1');
    const a = await w.sessions.authenticate(
      issued.token,
      'CUSTOMER',
      '10.0.0.1',
    );
    expect(a).not.toBeNull();
    expect(await events('session.network_changed', id)).toBe(0);
    const b = await w.sessions.authenticate(
      issued.token,
      'CUSTOMER',
      '10.0.0.2',
    );
    expect(b?.userId).toBe(id);
    expect(await events('session.network_changed', id)).toBe(1);
    await w.sessions.authenticate(issued.token, 'CUSTOMER', '10.0.0.2');
    expect(await events('session.network_changed', id)).toBe(1);
    await w.sessions.authenticate(issued.token, 'CUSTOMER', '10.0.0.1');
    expect(await events('session.network_changed', id)).toBe(2);
    await w.sessions.authenticate(issued.token, 'CUSTOMER');
    expect(await events('session.network_changed', id)).toBe(2);
    const sev = await w.db.query<{ severity: string }>(
      `SELECT DISTINCT severity::text AS severity FROM app.security_events WHERE event_type = 'session.network_changed' AND subject_user_id = $1`,
      [id],
    );
    expect(sev.rows).toEqual([{ severity: 'INFO' }]);
  });

  it('stores only a keyed fingerprint and never the address', async () => {
    const { id, issued } = await customerSession('10.9.8.7');
    await w.sessions.authenticate(issued.token, 'CUSTOMER', '10.9.8.6');
    const rows = await w.db.query<{ len: number; text: string }>(
      `SELECT octet_length(network_fingerprint) AS len, encode(network_fingerprint, 'escape') AS text FROM app.user_sessions WHERE user_id = $1 AND network_fingerprint IS NOT NULL`,
      [id],
    );
    expect(rows.rows[0].len).toBe(32);
    expect(rows.rows[0].text).not.toContain('10.9.8');
    const leaked = await w.count(
      `SELECT count(*) AS n FROM app.security_events WHERE subject_user_id = $1 AND (details::text LIKE '%10.9.8%' OR encode(network_fingerprint, 'escape') LIKE '%10.9.8%')`,
      [id],
    );
    expect(leaked).toBe(0);
  });

  it('asks staff for a new second factor after a network change', async () => {
    const id = w.ids.finance2;
    const issued = await w.sessions.create({
      userId: id,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '10.1.0.1',
    });
    const same = await w.sessions.authenticate(
      issued.token,
      'STAFF',
      '10.1.0.1',
    );
    expect(same?.mfaFresh).toBe(true);
    const moved = await w.sessions.authenticate(
      issued.token,
      'STAFF',
      '10.1.0.2',
    );
    expect(moved?.mfaFresh).toBe(false);
    expect(await events('session.network_changed', id)).toBe(1);
    const sev = await w.db.query<{ severity: string }>(
      `SELECT severity::text AS severity FROM app.security_events WHERE event_type = 'session.network_changed' AND subject_user_id = $1`,
      [id],
    );
    expect(sev.rows).toEqual([{ severity: 'WARNING' }]);
    expect(await w.sessions.markMfa(moved!)).toBe(true);
    const again = await w.sessions.authenticate(
      issued.token,
      'STAFF',
      '10.1.0.2',
    );
    expect(again?.mfaFresh).toBe(true);
    const back = await w.sessions.authenticate(
      issued.token,
      'STAFF',
      '10.1.0.1',
    );
    expect(back?.mfaFresh).toBe(false);
  });

  it('keeps at most five customer sessions and revokes the oldest', async () => {
    const first = await customerSession('10.2.0.1');
    const tokens = [first.issued.token];
    for (let i = 0; i < 5; i += 1) {
      tokens.push((await customerSession('10.2.0.1', first.id)).issued.token);
    }
    expect(await active(first.id, 'CUSTOMER')).toBe(5);
    expect(await w.sessions.authenticate(tokens[0], 'CUSTOMER')).toBeNull();
    for (const token of tokens.slice(1)) {
      expect(await w.sessions.authenticate(token, 'CUSTOMER')).not.toBeNull();
    }
    expect(await events('session.limit_revoked', first.id)).toBe(2);
  });

  it('keeps at most two staff sessions', async () => {
    const id = w.ids.keeper;
    await w.db.query(
      'UPDATE app.user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [id],
    );
    const tokens: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      tokens.push(
        (
          await w.sessions.create({
            userId: id,
            audience: 'STAFF',
            strength: 'PASSWORD_AND_TOTP',
            network: '10.3.0.1',
          })
        ).token,
      );
    }
    expect(await active(id, 'STAFF')).toBe(2);
    expect(await w.sessions.authenticate(tokens[0], 'STAFF')).toBeNull();
    expect(await w.sessions.authenticate(tokens[2], 'STAFF')).not.toBeNull();
  });

  it('holds the cap when sign-ins arrive together and ignores idle sessions', async () => {
    const first = await customerSession('10.4.0.1');
    await Promise.all(
      Array.from({ length: 8 }, () => customerSession('10.4.0.1', first.id)),
    );
    expect(await active(first.id, 'CUSTOMER')).toBe(5);
    const idle = await customerSession('10.5.0.1');
    await w.db.query(
      `UPDATE app.user_sessions SET last_seen_at = now() - interval '8 days', created_at = now() - interval '9 days' WHERE user_id = $1`,
      [idle.id],
    );
    for (let i = 0; i < 5; i += 1) {
      await customerSession('10.5.0.1', idle.id);
    }
    expect(await events('session.limit_revoked', idle.id)).toBe(0);
  });

  it('keeps the network of a rotated session', async () => {
    const { id, issued } = await customerSession('10.6.0.1');
    const principal = await w.sessions.authenticate(
      issued.token,
      'CUSTOMER',
      '10.6.0.1',
    );
    const next = await w.sessions.rotate(principal!, 'PHONE_OTP', '10.6.0.1');
    expect(next).not.toBeNull();
    await w.sessions.authenticate(next!.token, 'CUSTOMER', '10.6.0.1');
    expect(await events('session.network_changed', id)).toBe(0);
    await w.sessions.authenticate(next!.token, 'CUSTOMER', '10.6.0.9');
    expect(await events('session.network_changed', id)).toBe(1);
  });
  it('reads the address in both session guards', async () => {
    const { id, issued } = await customerSession('10.7.0.1');
    await w.get('/orders', `__Host-store_session=${issued.token}`).expect(200);
    expect(await events('session.network_changed', id)).toBe(1);
    const staff = w.ids.finance2;
    const token = (
      await w.sessions.create({
        userId: staff,
        audience: 'STAFF',
        strength: 'PASSWORD_AND_TOTP',
        network: '10.7.0.2',
      })
    ).token;
    const res = await w.post(
      '/staff/finance/orders/KW-0000-0000/verifications',
      {},
      `__Host-store_staff=${token}`,
    );
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'step_up_required' });
    expect(await events('session.network_changed', staff)).toBeGreaterThan(0);
  });
});
