CREATE FUNCTION "grant_authority_check"(p_actor uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'grant actor must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_actor AND ur.revoked_at IS NULL AND r.family = 'STORE_OWNER'
  ) THEN
    RAISE EXCEPTION 'grant actor lacks an active store owner role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "grant_authority_check"(uuid) TO store_app;

CREATE FUNCTION "staff_grants_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.granted_by);
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION "staff_grants_before_revoke"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.revoked_by);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "user_roles_before_insert" BEFORE INSERT ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "staff_grants_before_insert"();
CREATE TRIGGER "user_roles_before_revoke" BEFORE UPDATE OF "revoked_by", "revoked_at" ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "staff_grants_before_revoke"();
CREATE TRIGGER "user_location_grants_before_insert" BEFORE INSERT ON "user_location_grants" FOR EACH ROW EXECUTE FUNCTION "staff_grants_before_insert"();
CREATE TRIGGER "user_location_grants_before_revoke" BEFORE UPDATE OF "revoked_by", "revoked_at" ON "user_location_grants" FOR EACH ROW EXECUTE FUNCTION "staff_grants_before_revoke"();
