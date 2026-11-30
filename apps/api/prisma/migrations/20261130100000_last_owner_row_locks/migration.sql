CREATE OR REPLACE FUNCTION "last_owner_check"(p_user uuid, p_grant uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_owner record;
  v_others integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app.store_owner'));
  IF NOT EXISTS (SELECT 1 FROM app.users WHERE id = p_user AND status = 'ACTIVE') THEN
    RETURN;
  END IF;
  FOR v_owner IN
    SELECT ur.id FROM app.user_roles ur
      JOIN app.roles r ON r.id = ur.role_id
      JOIN app.users u ON u.id = ur.user_id
    WHERE r.family = 'STORE_OWNER' AND ur.revoked_at IS NULL AND u.status = 'ACTIVE'
      AND (p_grant IS NULL OR ur.id <> p_grant)
      AND (p_grant IS NOT NULL OR ur.user_id <> p_user)
    FOR UPDATE OF ur, u
  LOOP
    v_others := v_others + 1;
  END LOOP;
  IF v_others = 0 THEN
    RAISE EXCEPTION 'the last active store owner cannot be removed' USING ERRCODE = 'check_violation';
  END IF;
END
$$;
