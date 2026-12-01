CREATE OR REPLACE FUNCTION "staff_grants_revoke_sessions"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    UPDATE app.user_sessions SET revoked_at = clock_timestamp()
     WHERE user_id = NEW.user_id AND audience = 'STAFF' AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION "users_revoke_sessions"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' THEN
    UPDATE app.user_sessions SET revoked_at = clock_timestamp()
     WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
