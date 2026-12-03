CREATE FUNCTION "orders_payment_transition_authority"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF session_user <> 'store_migrator' AND pg_trigger_depth() < 2 AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    IF v_actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM app.user_roles ur
        JOIN app.roles r ON r.id = ur.role_id
        JOIN app.users u ON u.id = ur.user_id
       WHERE ur.user_id = v_actor AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
    ) THEN
      RAISE EXCEPTION 'payment status changes need an active finance role' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_payment_transition_authority" BEFORE UPDATE OF "payment_status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_payment_transition_authority"();
