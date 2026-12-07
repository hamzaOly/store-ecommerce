INSERT INTO "permissions" ("code") VALUES ('fulfilment:update');

INSERT INTO "role_family_permissions" ("family", "permission_id")
SELECT f, p."id" FROM "permissions" p, unnest(ARRAY['SALES', 'STORE_OWNER']::"role_family"[]) AS f
 WHERE p."code" = 'fulfilment:update';

ALTER TABLE "shipments" DROP CONSTRAINT "shipments_method_check";
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_method_check" CHECK (
  ("delivery_method" = 'PICKUP' AND "carrier_name" IS NULL AND "tracking_reference" IS NULL)
  OR ("delivery_method" = 'DELIVERY' AND (
        ("carrier_name" IS NULL AND "tracking_reference" IS NULL)
     OR ("carrier_name" IS NOT NULL AND char_length("carrier_name") BETWEEN 1 AND 100))));

CREATE FUNCTION "fulfilment_staff_check"(p_user uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_user IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'fulfilment operator must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = p_user AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family IN ('SALES', 'STORE_OWNER')
    FOR SHARE OF ur, u
  ) THEN
    RAISE EXCEPTION 'fulfilment operator lacks an active sales or store owner role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "fulfilment_staff_check"(uuid) TO store_app;

CREATE OR REPLACE FUNCTION "shipments_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_method text;
BEGIN
  PERFORM app.fulfilment_staff_check(NEW.created_by);
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'OPEN' OR NOT EXISTS (SELECT 1 FROM app.sales_handoffs WHERE order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'shipment needs an open order handed to sales' USING ERRCODE = 'check_violation';
  END IF;
  SELECT delivery_method::text INTO v_method FROM app.order_versions WHERE order_id = NEW.order_id ORDER BY version_number DESC LIMIT 1;
  IF v_method IS DISTINCT FROM NEW.delivery_method::text THEN
    RAISE EXCEPTION 'shipment method differs from the order' USING ERRCODE = 'check_violation';
  END IF;
  NEW.status := 'PREPARING';
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "tracking_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_method text;
  v_carrier text;
BEGIN
  PERFORM app.fulfilment_staff_check(NEW.recorded_by);
  SELECT status::text, delivery_method::text, carrier_name INTO v_status, v_method, v_carrier FROM app.shipments WHERE id = NEW.shipment_id FOR UPDATE;
  IF NOT (
       (v_method = 'DELIVERY' AND v_status = 'PREPARING' AND NEW.status = 'HANDED_OFF')
    OR (v_method = 'DELIVERY' AND v_status = 'HANDED_OFF' AND NEW.status IN ('DELIVERED', 'FAILED'))
    OR (v_method = 'DELIVERY' AND v_status = 'FAILED' AND NEW.status IN ('HANDED_OFF', 'RETURNED'))
    OR (v_method = 'PICKUP' AND v_status = 'PREPARING' AND NEW.status = 'DELIVERED')
  ) THEN
    RAISE EXCEPTION 'invalid shipment transition' USING ERRCODE = 'check_violation';
  END IF;
  IF v_status = 'PREPARING' AND NOT EXISTS (SELECT 1 FROM app.shipment_items WHERE shipment_id = NEW.shipment_id) THEN
    RAISE EXCEPTION 'shipment has no items' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.occurred_at > now()::timestamptz(3) THEN
    RAISE EXCEPTION 'tracking event is in the future' USING ERRCODE = 'check_violation';
  END IF;
  NEW.recorded_at := now();
  UPDATE app.shipments SET status = NEW.status, updated_at = now() WHERE id = NEW.shipment_id;
  RETURN NEW;
END
$$;

CREATE FUNCTION "orders_sales_fulfilment_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_method text;
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF NEW.fulfillment_status IS NOT DISTINCT FROM OLD.fulfillment_status
     OR NOT (OLD.fulfillment_status IN ('READY_FOR_PICKUP', 'READY_FOR_DELIVERY', 'HANDED_OFF', 'DELIVERED')
          OR NEW.fulfillment_status IN ('READY_FOR_PICKUP', 'READY_FOR_DELIVERY', 'HANDED_OFF', 'DELIVERED')) THEN
    RETURN NEW;
  END IF;
  PERFORM app.fulfilment_staff_check(v_actor);
  IF NEW.status IS DISTINCT FROM 'OPEN' OR NOT EXISTS (SELECT 1 FROM app.sales_handoffs WHERE order_id = NEW.id) THEN
    RAISE EXCEPTION 'fulfilment needs an open order handed to sales' USING ERRCODE = 'check_violation';
  END IF;
  SELECT delivery_method::text INTO v_method FROM app.order_versions WHERE order_id = NEW.id ORDER BY version_number DESC LIMIT 1;
  IF NOT (
       (OLD.fulfillment_status = 'SALES_REVIEW' AND v_method = 'PICKUP' AND NEW.fulfillment_status = 'READY_FOR_PICKUP')
    OR (OLD.fulfillment_status = 'SALES_REVIEW' AND v_method = 'DELIVERY' AND NEW.fulfillment_status = 'READY_FOR_DELIVERY')
    OR (OLD.fulfillment_status = 'READY_FOR_PICKUP' AND NEW.fulfillment_status = 'DELIVERED')
    OR (OLD.fulfillment_status = 'READY_FOR_DELIVERY' AND NEW.fulfillment_status = 'HANDED_OFF')
    OR (OLD.fulfillment_status = 'HANDED_OFF' AND v_method = 'DELIVERY' AND NEW.fulfillment_status = 'DELIVERED')
  ) THEN
    RAISE EXCEPTION 'invalid fulfilment transition' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_sales_fulfilment_guard" BEFORE UPDATE OF "fulfillment_status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_sales_fulfilment_guard"();
