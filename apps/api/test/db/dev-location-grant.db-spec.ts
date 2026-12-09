import { grantOwnerLocations } from '../../scripts/dev-location-grant.ts';
import { World } from './stage7-world.js';

const SYSTEM = '00000000-0000-4000-8000-000000000001';

describe('break-glass location grant for the dev owner (db)', () => {
  const w = new World();
  let login = '';
  let location = '';
  let granted = 0;

  beforeAll(async () => {
    await w.start();
    await w.variant('WAREHOUSE');
    location = await w.one('SELECT id FROM app.inventory_locations LIMIT 1');
    login = `t${w.t}.owner`;
    await w.db.query(
      'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
      [w.ids.owner, login],
    );
  });
  afterAll(async () => {
    await w.stop();
  });

  const move = () =>
    w.post(
      '/staff/inventory/movements',
      {
        variantId: variantId,
        locationId: location,
        reason: 'INITIAL',
        delta: 3,
        operationKey: `grant-test-${w.t}-${String(Math.random()).slice(2, 8)}`,
      },
      w.staff.owner,
    );
  let variantId = '';

  it('lets the owner record stock only after the grant, with an audit row and a security event', async () => {
    variantId = await w.one(
      `SELECT id FROM app.product_variants WHERE fulfillment_mode = 'WAREHOUSE' ORDER BY created_at DESC LIMIT 1`,
    );
    await move().expect(403);
    const made = await grantOwnerLocations(w.db, login);
    expect(made).toBeGreaterThanOrEqual(1);
    granted = made;
    const grant = await w.db.query<{ id: string; granted_by: string }>(
      'SELECT id, granted_by FROM app.user_location_grants WHERE user_id = $1 AND location_id = $2 AND revoked_at IS NULL',
      [w.ids.owner, location],
    );
    expect(grant.rows).toHaveLength(1);
    expect(grant.rows[0]?.granted_by).toBe(SYSTEM);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.audit_logs WHERE entity_type = 'location_grant' AND action = 'grant' AND actor_id = $1 AND entity_id = $2`,
        [SYSTEM, grant.rows[0]?.id],
      ),
    ).toBe(1);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.security_events WHERE event_type = 'staff.break_glass_grant' AND subject_user_id = $1`,
        [w.ids.owner],
      ),
    ).toBe(1);
    await move().expect(201);
  });

  it('does nothing the second time', async () => {
    expect(await grantOwnerLocations(w.db, login)).toBe(0);
    expect(
      await w.count(
        `SELECT count(*) AS n FROM app.user_location_grants WHERE user_id = $1 AND revoked_at IS NULL`,
        [w.ids.owner],
      ),
    ).toBe(granted);
  });

  it('refuses a login that is not an active store owner', async () => {
    await expect(grantOwnerLocations(w.db, 'nobody.here')).rejects.toThrow(
      'no active store owner',
    );
  });
});
