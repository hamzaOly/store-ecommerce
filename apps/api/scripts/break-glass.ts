import type pg from 'pg';

export const SYSTEM = '00000000-0000-4000-8000-000000000001';

export async function grantActiveLocations(
  client: pg.Client,
  userId: string,
): Promise<number> {
  const made = await client.query<{ id: string }>(
    `INSERT INTO app.user_location_grants (user_id, location_id, granted_by)
     SELECT $1, l.id, $2 FROM app.inventory_locations l
      WHERE l.status = 'ACTIVE'
        AND NOT EXISTS (
          SELECT 1 FROM app.user_location_grants g
           WHERE g.user_id = $1 AND g.location_id = l.id AND g.revoked_at IS NULL)
     RETURNING id`,
    [userId, SYSTEM],
  );
  for (const row of made.rows) {
    await client.query(
      `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
       VALUES ('USER', $1, 'location_grant', $2, 'grant', 'SUCCEEDED', gen_random_uuid(), '{"via":"break_glass"}')`,
      [SYSTEM, row.id],
    );
  }
  if (made.rows.length > 0) {
    await client.query(
      `INSERT INTO app.security_events (event_type, severity, subject_user_id, correlation_id, details)
       VALUES ('staff.break_glass_grant', 'HIGH', $1, gen_random_uuid(), '{"reason":"store_migrator"}')`,
      [userId],
    );
  }
  return made.rows.length;
}
