CREATE TYPE "shipment_status" AS ENUM ('PREPARING', 'HANDED_OFF', 'DELIVERED', 'FAILED', 'RETURNED');

CREATE TABLE "supplier_receipts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "purchase_order_item_id" UUID NOT NULL,
    "received_quantity" INTEGER NOT NULL,
    "evidence_reference" TEXT NOT NULL,
    "received_by" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shipments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "delivery_method" "delivery_method" NOT NULL,
    "carrier_name" TEXT,
    "tracking_reference" TEXT,
    "status" "shipment_status" NOT NULL DEFAULT 'PREPARING',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shipment_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "shipment_id" UUID NOT NULL,
    "allocation_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tracking_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "shipment_id" UUID NOT NULL,
    "status" "shipment_status" NOT NULL,
    "event_reference" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tracking_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_receipts_purchase_order_item_id_idx" ON "supplier_receipts"("purchase_order_item_id");

CREATE INDEX "shipments_order_id_idx" ON "shipments"("order_id");

CREATE INDEX "shipment_items_allocation_id_idx" ON "shipment_items"("allocation_id");

CREATE UNIQUE INDEX "shipment_items_shipment_id_allocation_id_key" ON "shipment_items"("shipment_id", "allocation_id");

CREATE INDEX "tracking_events_shipment_id_recorded_at_idx" ON "tracking_events"("shipment_id", "recorded_at");

CREATE UNIQUE INDEX "tracking_events_shipment_id_event_reference_key" ON "tracking_events"("shipment_id", "event_reference");

ALTER TABLE "supplier_receipts" ADD CONSTRAINT "supplier_receipts_purchase_order_item_id_fkey" FOREIGN KEY ("purchase_order_item_id") REFERENCES "supplier_purchase_order_items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_receipts" ADD CONSTRAINT "supplier_receipts_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "fulfillment_allocations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "tracking_events" ADD CONSTRAINT "tracking_events_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "tracking_events" ADD CONSTRAINT "tracking_events_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "shipments_tracking_key" ON "shipments"("carrier_name", "tracking_reference") WHERE "tracking_reference" IS NOT NULL;

ALTER TABLE "supplier_receipts" ADD CONSTRAINT "supplier_receipts_values_check" CHECK ("received_quantity" > 0 AND char_length("evidence_reference") BETWEEN 1 AND 500);
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_method_check" CHECK (("delivery_method" = 'PICKUP' AND "carrier_name" IS NULL AND "tracking_reference" IS NULL) OR ("delivery_method" = 'DELIVERY' AND "carrier_name" IS NOT NULL AND char_length("carrier_name") BETWEEN 1 AND 100));
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_tracking_check" CHECK ("tracking_reference" IS NULL OR (char_length("tracking_reference") BETWEEN 1 AND 100 AND "tracking_reference" = btrim("tracking_reference")));
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "tracking_events" ADD CONSTRAINT "tracking_events_values_check" CHECK ("status" <> 'PREPARING' AND ("event_reference" IS NULL OR char_length("event_reference") BETWEEN 1 AND 100));

CREATE FUNCTION "supplier_receipts_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_accepted integer;
  v_received integer;
BEGIN
  PERFORM app.supplier_staff_check(NEW.received_by);
  PERFORM 1 FROM app.supplier_purchase_order_items WHERE id = NEW.purchase_order_item_id FOR UPDATE;
  SELECT accepted_quantity INTO v_accepted FROM app.supplier_confirmations WHERE purchase_order_item_id = NEW.purchase_order_item_id;
  SELECT coalesce(sum(received_quantity), 0) INTO v_received FROM app.supplier_receipts WHERE purchase_order_item_id = NEW.purchase_order_item_id;
  IF v_accepted IS NULL OR v_received + NEW.received_quantity > v_accepted THEN
    RAISE EXCEPTION 'receipt exceeds confirmed quantity' USING ERRCODE = 'check_violation';
  END IF;
  NEW.received_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_receipts_before_insert" BEFORE INSERT ON "supplier_receipts" FOR EACH ROW EXECUTE FUNCTION "supplier_receipts_before_insert"();

CREATE FUNCTION "shipments_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_method text;
BEGIN
  PERFORM app.supplier_staff_check(NEW.created_by);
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
CREATE TRIGGER "shipments_before_insert" BEFORE INSERT ON "shipments" FOR EACH ROW EXECUTE FUNCTION "shipments_before_insert"();

CREATE FUNCTION "shipments_status_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'shipment status is derived from tracking events' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "shipments_status_guard" BEFORE UPDATE OF "status" ON "shipments" FOR EACH ROW EXECUTE FUNCTION "shipments_status_guard"();

CREATE FUNCTION "shipment_items_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_order uuid;
  v_shipment_status text;
  v_alloc_order uuid;
  v_alloc_state text;
  v_alloc_type text;
  v_alloc_quantity integer;
  v_limit integer;
  v_shipped integer;
BEGIN
  SELECT order_id, status::text INTO v_order, v_shipment_status FROM app.shipments WHERE id = NEW.shipment_id;
  PERFORM 1 FROM app.orders WHERE id = v_order FOR UPDATE;
  IF v_shipment_status IS DISTINCT FROM 'PREPARING' THEN
    RAISE EXCEPTION 'shipment is not being prepared' USING ERRCODE = 'check_violation';
  END IF;
  SELECT order_id, state::text, source_type::text, quantity INTO v_alloc_order, v_alloc_state, v_alloc_type, v_alloc_quantity
    FROM app.fulfillment_allocations WHERE id = NEW.allocation_id;
  IF v_alloc_order IS DISTINCT FROM v_order OR v_alloc_state IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'shipment item outside an active allocation of the order' USING ERRCODE = 'check_violation';
  END IF;
  IF v_alloc_type = 'WAREHOUSE' THEN
    IF NOT EXISTS (SELECT 1 FROM app.stock_reservations WHERE allocation_id = NEW.allocation_id AND status = 'CONFIRMED') THEN
      RAISE EXCEPTION 'warehouse allocation is not sold' USING ERRCODE = 'check_violation';
    END IF;
    v_limit := v_alloc_quantity;
  ELSE
    SELECT coalesce(sum(r.received_quantity), 0) INTO v_limit
      FROM app.supplier_receipts r
      JOIN app.supplier_purchase_order_items i ON i.id = r.purchase_order_item_id
     WHERE i.allocation_id = NEW.allocation_id;
  END IF;
  SELECT coalesce(sum(si.quantity), 0) INTO v_shipped
    FROM app.shipment_items si
    JOIN app.shipments s ON s.id = si.shipment_id
   WHERE si.allocation_id = NEW.allocation_id AND s.status <> 'RETURNED';
  IF v_shipped + NEW.quantity > v_limit THEN
    RAISE EXCEPTION 'shipment exceeds available allocation quantity' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "shipment_items_before_insert" BEFORE INSERT ON "shipment_items" FOR EACH ROW EXECUTE FUNCTION "shipment_items_before_insert"();

CREATE FUNCTION "tracking_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_method text;
  v_carrier text;
BEGIN
  PERFORM app.supplier_staff_check(NEW.recorded_by);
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
CREATE TRIGGER "tracking_events_before_insert" BEFORE INSERT ON "tracking_events" FOR EACH ROW EXECUTE FUNCTION "tracking_events_before_insert"();

GRANT INSERT ON "supplier_receipts", "shipments", "shipment_items", "tracking_events" TO store_app;
GRANT UPDATE ("carrier_name", "tracking_reference", "updated_at") ON "shipments" TO store_app;
