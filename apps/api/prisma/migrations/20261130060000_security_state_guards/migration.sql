CREATE FUNCTION "user_sessions_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'session revocation is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_sessions_guard" BEFORE UPDATE ON "user_sessions" FOR EACH ROW EXECUTE FUNCTION "user_sessions_guard"();

CREATE FUNCTION "otp_challenges_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.attempt_count < OLD.attempt_count THEN
    RAISE EXCEPTION 'OTP attempt count never decreases' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
    RAISE EXCEPTION 'OTP consumption is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "otp_challenges_guard" BEFORE UPDATE ON "otp_challenges" FOR EACH ROW EXECUTE FUNCTION "otp_challenges_guard"();

CREATE FUNCTION "user_phones_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.removed_at IS NOT NULL AND (NEW.removed_at IS DISTINCT FROM OLD.removed_at OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
    RAISE EXCEPTION 'a removed phone is final' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'phone verification is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_phones_guard" BEFORE UPDATE ON "user_phones" FOR EACH ROW EXECUTE FUNCTION "user_phones_guard"();

CREATE FUNCTION "staff_grants_revocation_final"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at, NEW.revoked_by) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by) THEN
    RAISE EXCEPTION 'grant revocation is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_roles_revocation_final" BEFORE UPDATE OF "revoked_by", "revoked_at" ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "staff_grants_revocation_final"();
CREATE TRIGGER "user_location_grants_revocation_final" BEFORE UPDATE OF "revoked_by", "revoked_at" ON "user_location_grants" FOR EACH ROW EXECUTE FUNCTION "staff_grants_revocation_final"();

CREATE FUNCTION "staff_grants_revoke_sessions"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    UPDATE app.user_sessions SET revoked_at = now()
     WHERE user_id = NEW.user_id AND audience = 'STAFF' AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "user_roles_revoke_sessions" AFTER UPDATE OF "revoked_at" ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "staff_grants_revoke_sessions"();
CREATE TRIGGER "user_location_grants_revoke_sessions" AFTER UPDATE OF "revoked_at" ON "user_location_grants" FOR EACH ROW EXECUTE FUNCTION "staff_grants_revoke_sessions"();

CREATE FUNCTION "users_revoke_sessions"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' THEN
    UPDATE app.user_sessions SET revoked_at = now()
     WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "users_revoke_sessions" AFTER UPDATE OF "status" ON "users" FOR EACH ROW EXECUTE FUNCTION "users_revoke_sessions"();
