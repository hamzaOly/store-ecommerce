import {
  createOwner,
  grantFirstLocations,
} from '../../scripts/ops-bootstrap-owner.ts';
import { World } from './stage7-world.js';

const SYSTEM = '00000000-0000-4000-8000-000000000001';

describe('first owner bootstrap (db)', () => {
  const w = new World();
  let n = 0;
  const login = () => `t${w.t}.boot${String((n += 1))}`;

  beforeAll(async () => {
    await w.start();
    await w.variant('WAREHOUSE');
  });
  afterAll(async () => {
    await w.stop();
  });

  const inTx = async (work: () => Promise<void>, withoutOwners = true) => {
    await w.db.query('BEGIN');
    try {
      if (withoutOwners) {
        await w.db.query(
          `UPDATE app.user_roles SET revoked_at = clock_timestamp(), revoked_by = $1
            WHERE revoked_at IS NULL
              AND role_id IN (SELECT id FROM app.roles WHERE family = 'STORE_OWNER')`,
          [SYSTEM],
        );
      }
      await work();
    } finally {
      await w.db.query('ROLLBACK');
    }
  };

  it('creates the first owner with an invite, a role, an audit row and a security event, and no token in the records', async () => {
    const name = login();
    await inTx(async () => {
      const made = await createOwner(w.db, name);
      expect(made.token.length).toBeGreaterThan(20);
      expect(
        await w.count(
          `SELECT count(*) AS n FROM app.staff_accounts WHERE login_name = $1 AND user_id = $2`,
          [name, made.userId],
        ),
      ).toBe(1);
      const role = await w.db.query<{ granted_by: string; family: string }>(
        `SELECT ur.granted_by, r.family FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
          WHERE ur.user_id = $1 AND ur.revoked_at IS NULL`,
        [made.userId],
      );
      expect(role.rows).toEqual([
        { granted_by: SYSTEM, family: 'STORE_OWNER' },
      ]);
      expect(
        await w.count(
          `SELECT count(*) AS n FROM app.audit_logs WHERE entity_type = 'user_role' AND action = 'role.grant' AND actor_id = $1 AND details->>'user' = $2`,
          [SYSTEM, made.userId],
        ),
      ).toBe(1);
      for (const type of [
        'staff.break_glass_invite',
        'staff.break_glass_grant',
      ]) {
        expect(
          await w.count(
            `SELECT count(*) AS n FROM app.security_events WHERE event_type = $1 AND subject_user_id = $2 AND severity = 'HIGH'`,
            [type, made.userId],
          ),
        ).toBe(1);
      }
      expect(
        await w.count(
          `SELECT count(*) AS n FROM (
             SELECT details::text AS d FROM app.audit_logs WHERE occurred_at > now() - interval '1 minute'
             UNION ALL
             SELECT details::text FROM app.security_events WHERE occurred_at > now() - interval '1 minute') x
            WHERE position($1 in x.d) > 0`,
          [made.token],
        ),
      ).toBe(0);
      await expect(createOwner(w.db, login())).rejects.toThrow(
        'an active store owner already exists',
      );
    });
  });

  it('refuses when a store owner already exists and creates nothing', async () => {
    const name = login();
    await inTx(async () => {
      await expect(createOwner(w.db, name)).rejects.toThrow(
        'an active store owner already exists',
      );
      expect(
        await w.count(
          'SELECT count(*) AS n FROM app.staff_accounts WHERE login_name = $1',
          [name],
        ),
      ).toBe(0);
    }, false);
  });

  it('refuses a login that already exists and a bad login', async () => {
    await inTx(async () => {
      await expect(createOwner(w.db, 'Bad Login')).rejects.toThrow(
        'login name must match',
      );
    });
    const name = login();
    await inTx(async () => {
      const user = await w.one(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      );
      await w.db.query(
        'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
        [user, name],
      );
      await expect(createOwner(w.db, name)).rejects.toThrow(
        'that login already exists',
      );
    });
  });

  it('grants the first locations once, to the only owner', async () => {
    const name = login();
    await inTx(async () => {
      const made = await createOwner(w.db, name);
      const count = await grantFirstLocations(w.db, name);
      expect(count).toBeGreaterThanOrEqual(1);
      const grants = await w.db.query<{ granted_by: string }>(
        `SELECT granted_by FROM app.user_location_grants WHERE user_id = $1 AND revoked_at IS NULL`,
        [made.userId],
      );
      expect(grants.rows).toHaveLength(count);
      expect(grants.rows.every((g) => g.granted_by === SYSTEM)).toBe(true);
      expect(
        await w.count(
          `SELECT count(*) AS n FROM app.audit_logs WHERE entity_type = 'location_grant' AND actor_id = $1 AND details->>'via' = 'break_glass' AND entity_id IN (SELECT id FROM app.user_location_grants WHERE user_id = $2)`,
          [SYSTEM, made.userId],
        ),
      ).toBe(count);
      await expect(grantFirstLocations(w.db, name)).rejects.toThrow(
        'already holds a location grant',
      );
    });
  });

  it('refuses the location grant when another owner exists or the login is not an owner', async () => {
    const name = login();
    await inTx(async () => {
      await createOwner(w.db, name);
      const role = await w.one(
        `INSERT INTO app.roles (code, family) VALUES ($1, 'STORE_OWNER') RETURNING id`,
        [`s7_o2_${w.t}_${String(n)}`],
      );
      await w.db.query(
        'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
        [w.ids.finance, role, SYSTEM],
      );
      await expect(grantFirstLocations(w.db, name)).rejects.toThrow(
        'another store owner exists',
      );
      await expect(grantFirstLocations(w.db, 'nobody.here')).rejects.toThrow(
        'no active store owner',
      );
    });
  });

  it('refuses the location grant when there is no active location', async () => {
    const name = login();
    await inTx(async () => {
      await createOwner(w.db, name);
      await w.db.query(
        'ALTER TABLE app.inventory_locations DISABLE TRIGGER USER',
      );
      await w.db.query(
        `UPDATE app.inventory_locations SET status = 'INACTIVE' WHERE status = 'ACTIVE'`,
      );
      await expect(grantFirstLocations(w.db, name)).rejects.toThrow(
        'no active location yet',
      );
    });
  });
});
