CREATE FUNCTION "audit_tables_no_delete"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user = 'store_migrator' AND current_setting('app.audit_cleanup', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION '% rejects %', TG_TABLE_NAME, TG_OP USING ERRCODE = 'check_violation';
END
$$;

CREATE TRIGGER "audit_logs_no_delete" BEFORE DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "audit_tables_no_delete"();
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION "audit_tables_no_delete"();
CREATE TRIGGER "security_events_no_delete" BEFORE DELETE ON "security_events" FOR EACH ROW EXECUTE FUNCTION "audit_tables_no_delete"();
CREATE TRIGGER "security_events_no_truncate" BEFORE TRUNCATE ON "security_events" FOR EACH STATEMENT EXECUTE FUNCTION "audit_tables_no_delete"();

CREATE FUNCTION "user_roles_audit"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  INSERT INTO audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
  VALUES (
    CASE WHEN v_actor IS NULL THEN 'SERVICE' ELSE 'USER' END::actor_kind,
    v_actor,
    'user_role',
    NEW.id,
    CASE TG_OP WHEN 'INSERT' THEN 'role.grant' ELSE 'role.revoke' END,
    'SUCCEEDED',
    gen_random_uuid(),
    jsonb_build_object('user', NEW.user_id, 'role', NEW.role_id)
  );
  RETURN NULL;
END
$$;

CREATE TRIGGER "user_roles_audit_grant" AFTER INSERT ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "user_roles_audit"();
CREATE TRIGGER "user_roles_audit_revoke" AFTER UPDATE OF "revoked_at" ON "user_roles" FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION "user_roles_audit"();
