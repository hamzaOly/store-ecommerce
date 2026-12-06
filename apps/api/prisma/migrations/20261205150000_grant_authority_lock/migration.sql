CREATE OR REPLACE FUNCTION "grant_authority_check"(p_actor uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'grant actor must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = p_actor AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'STORE_OWNER'
    FOR SHARE OF ur, u
  ) THEN
    RAISE EXCEPTION 'grant actor lacks an active store owner role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
