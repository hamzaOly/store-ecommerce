CREATE FUNCTION "stock_movements_manual_authority"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_location uuid;
BEGIN
  IF session_user = 'store_migrator' OR NEW.reason NOT IN ('INITIAL', 'RECEIPT', 'ADJUSTMENT') THEN
    RETURN NEW;
  END IF;
  IF NEW.actor_id IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'stock movement actor must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur
      JOIN app.roles r ON r.id = ur.role_id
      JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.actor_id AND ur.revoked_at IS NULL AND u.status = 'ACTIVE'
      AND r.family IN ('WAREHOUSE_OPERATIONS', 'STORE_OWNER')
  ) THEN
    RAISE EXCEPTION 'stock movement actor lacks a warehouse or store owner role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT location_id INTO v_location FROM app.inventory WHERE id = NEW.inventory_id;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_location_grants
    WHERE user_id = NEW.actor_id AND location_id = v_location AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'stock movement actor lacks a grant for the location' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "stock_movements_manual_authority" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_manual_authority"();
