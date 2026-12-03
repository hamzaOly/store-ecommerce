CREATE FUNCTION "orders_cancel_authority"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF session_user <> 'store_migrator' AND pg_trigger_depth() < 2 THEN
    IF v_actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM app.user_roles ur
        JOIN app.roles r ON r.id = ur.role_id
        JOIN app.users u ON u.id = ur.user_id
       WHERE ur.user_id = v_actor AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
    ) THEN
      RAISE EXCEPTION 'cancelling an order needs an active finance role' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_cancel_authority" BEFORE UPDATE OF "status" ON "orders" FOR EACH ROW WHEN (NEW."status" = 'CANCELLED' AND OLD."status" IS DISTINCT FROM 'CANCELLED') EXECUTE FUNCTION "orders_cancel_authority"();

CREATE FUNCTION "orders_cancel_effects"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  UPDATE app.stock_reservations r
     SET status = 'RELEASED', updated_at = now()
    FROM app.fulfillment_allocations a
   WHERE a.id = r.allocation_id AND a.order_id = NEW.id
     AND r.status IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION');
  UPDATE app.fulfillment_allocations SET state = 'CANCELLED', updated_at = now()
   WHERE order_id = NEW.id AND state = 'ACTIVE';
  IF EXISTS (SELECT 1 FROM app.wallet_credit_verifications WHERE order_id = NEW.id) THEN
    UPDATE app.orders SET payment_status = 'REFUND_DUE', updated_at = now()
     WHERE id = NEW.id AND payment_status IS DISTINCT FROM 'REFUND_DUE';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "orders_cancel_effects" AFTER UPDATE OF "status" ON "orders" FOR EACH ROW WHEN (NEW."status" = 'CANCELLED' AND OLD."status" = 'OPEN') EXECUTE FUNCTION "orders_cancel_effects"();
