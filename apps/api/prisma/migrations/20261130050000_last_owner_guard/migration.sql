CREATE FUNCTION "last_owner_check"(p_user uuid, p_grant uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app.store_owner'));
  IF EXISTS (SELECT 1 FROM app.users WHERE id = p_user AND status = 'ACTIVE') AND NOT EXISTS (
    SELECT 1 FROM app.user_roles ur
      JOIN app.roles r ON r.id = ur.role_id
      JOIN app.users u ON u.id = ur.user_id
    WHERE r.family = 'STORE_OWNER' AND ur.revoked_at IS NULL AND u.status = 'ACTIVE'
      AND (p_grant IS NULL OR ur.id <> p_grant)
      AND (p_grant IS NOT NULL OR ur.user_id <> p_user)
  ) THEN
    RAISE EXCEPTION 'the last active store owner cannot be removed' USING ERRCODE = 'check_violation';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "last_owner_check"(uuid, uuid) TO store_app;

CREATE FUNCTION "user_roles_last_owner_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM app.roles WHERE id = OLD.role_id AND family = 'STORE_OWNER') THEN
    PERFORM app.last_owner_check(OLD.user_id, OLD.id);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_roles_last_owner_guard" BEFORE UPDATE OF "revoked_at" ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "user_roles_last_owner_guard"();

CREATE FUNCTION "users_last_owner_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' AND OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' AND EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = OLD.id AND ur.revoked_at IS NULL AND r.family = 'STORE_OWNER'
  ) THEN
    PERFORM app.last_owner_check(OLD.id, NULL);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "users_last_owner_guard" BEFORE UPDATE OF "status" ON "users" FOR EACH ROW EXECUTE FUNCTION "users_last_owner_guard"();
