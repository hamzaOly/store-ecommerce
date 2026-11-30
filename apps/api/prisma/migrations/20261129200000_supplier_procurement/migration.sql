CREATE TYPE "supplier_status" AS ENUM ('AWAITING_CONFIRMATION', 'CONFIRMED', 'PARTIAL', 'REJECTED', 'UNKNOWN', 'ESCALATED');

CREATE TYPE "supplier_failure_reason" AS ENUM ('STOCK_REJECTED', 'TIMEOUT', 'PRICE_CHANGED', 'FULFILLMENT_FAILED', 'CANCELLED');

CREATE TABLE "supplier_purchase_orders" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "supplier_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "merchant_reference" TEXT NOT NULL,
    "status" "supplier_status" NOT NULL DEFAULT 'AWAITING_CONFIRMATION',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_purchase_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_purchase_order_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "purchase_order_id" UUID NOT NULL,
    "allocation_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_cost_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_purchase_order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_confirmations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "purchase_order_item_id" UUID NOT NULL,
    "accepted_quantity" INTEGER NOT NULL,
    "confirmed_unit_cost_fils" BIGINT NOT NULL,
    "evidence_reference" TEXT NOT NULL,
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_confirmations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_failures" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "purchase_order_item_id" UUID NOT NULL,
    "reason" "supplier_failure_reason" NOT NULL,
    "affected_quantity" INTEGER NOT NULL,
    "evidence_reference" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_failures_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_purchase_orders_order_id_idx" ON "supplier_purchase_orders"("order_id");

CREATE INDEX "supplier_purchase_orders_group_id_idx" ON "supplier_purchase_orders"("group_id");

CREATE UNIQUE INDEX "supplier_purchase_orders_supplier_id_merchant_reference_key" ON "supplier_purchase_orders"("supplier_id", "merchant_reference");

CREATE INDEX "supplier_purchase_order_items_allocation_id_idx" ON "supplier_purchase_order_items"("allocation_id");

CREATE UNIQUE INDEX "supplier_purchase_order_items_purchase_order_id_allocation__key" ON "supplier_purchase_order_items"("purchase_order_id", "allocation_id");

CREATE UNIQUE INDEX "supplier_confirmations_purchase_order_item_id_key" ON "supplier_confirmations"("purchase_order_item_id");

CREATE INDEX "supplier_failures_purchase_order_item_id_recorded_at_idx" ON "supplier_failures"("purchase_order_item_id", "recorded_at");

ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_group_id_order_id_fkey" FOREIGN KEY ("group_id", "order_id") REFERENCES "order_fulfillment_groups"("id", "order_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_order_items" ADD CONSTRAINT "supplier_purchase_order_items_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "supplier_purchase_orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_order_items" ADD CONSTRAINT "supplier_purchase_order_items_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "fulfillment_allocations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_order_items" ADD CONSTRAINT "supplier_purchase_order_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_confirmations" ADD CONSTRAINT "supplier_confirmations_purchase_order_item_id_fkey" FOREIGN KEY ("purchase_order_item_id") REFERENCES "supplier_purchase_order_items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_confirmations" ADD CONSTRAINT "supplier_confirmations_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_failures" ADD CONSTRAINT "supplier_failures_purchase_order_item_id_fkey" FOREIGN KEY ("purchase_order_item_id") REFERENCES "supplier_purchase_order_items"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_failures" ADD CONSTRAINT "supplier_failures_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_reference_check" CHECK (char_length("merchant_reference") BETWEEN 1 AND 64 AND "merchant_reference" = btrim("merchant_reference"));
ALTER TABLE "supplier_purchase_order_items" ADD CONSTRAINT "supplier_purchase_order_items_values_check" CHECK ("quantity" > 0 AND "unit_cost_fils" > 0 AND "currency" = 'KWD');
ALTER TABLE "supplier_confirmations" ADD CONSTRAINT "supplier_confirmations_values_check" CHECK ("accepted_quantity" >= 0 AND "confirmed_unit_cost_fils" > 0 AND char_length("evidence_reference") BETWEEN 1 AND 500);
ALTER TABLE "supplier_failures" ADD CONSTRAINT "supplier_failures_values_check" CHECK ("affected_quantity" > 0 AND char_length("evidence_reference") BETWEEN 1 AND 500);

CREATE FUNCTION "supplier_staff_check"(p_user uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_user IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'supplier operator must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user AND ur.revoked_at IS NULL AND r.family = 'SALES'
  ) THEN
    RAISE EXCEPTION 'supplier operator lacks an active sales role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "supplier_staff_check"(uuid) TO store_app;

CREATE FUNCTION "supplier_purchase_orders_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_payment text;
  v_group_type text;
  v_group_supplier uuid;
BEGIN
  PERFORM app.supplier_staff_check(NEW.created_by);
  SELECT status::text, payment_status::text INTO v_status, v_payment FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'OPEN' OR v_payment NOT IN ('PAID_VERIFIED', 'OVERPAID') THEN
    RAISE EXCEPTION 'purchase order needs an open paid order' USING ERRCODE = 'check_violation';
  END IF;
  SELECT source_type::text, supplier_id INTO v_group_type, v_group_supplier FROM app.order_fulfillment_groups WHERE id = NEW.group_id;
  IF v_group_type IS DISTINCT FROM 'SUPPLIER' OR v_group_supplier IS DISTINCT FROM NEW.supplier_id THEN
    RAISE EXCEPTION 'purchase order outside its supplier group' USING ERRCODE = 'check_violation';
  END IF;
  NEW.status := 'AWAITING_CONFIRMATION';
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_purchase_orders_before_insert" BEFORE INSERT ON "supplier_purchase_orders" FOR EACH ROW EXECUTE FUNCTION "supplier_purchase_orders_before_insert"();

CREATE FUNCTION "supplier_purchase_orders_status_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND pg_trigger_depth() < 2 AND NEW.status NOT IN ('UNKNOWN', 'ESCALATED') THEN
    RAISE EXCEPTION 'purchase order status is derived from confirmations' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_purchase_orders_status_guard" BEFORE UPDATE OF "status" ON "supplier_purchase_orders" FOR EACH ROW EXECUTE FUNCTION "supplier_purchase_orders_status_guard"();

CREATE FUNCTION "supplier_purchase_order_items_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_group uuid;
  v_po_status text;
  v_alloc_group uuid;
  v_alloc_offer uuid;
  v_alloc_state text;
  v_alloc_type text;
  v_alloc_quantity integer;
  v_cost bigint;
BEGIN
  SELECT group_id, status::text INTO v_group, v_po_status FROM app.supplier_purchase_orders WHERE id = NEW.purchase_order_id FOR UPDATE;
  IF v_po_status IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'purchase order is not awaiting confirmation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT group_id, offer_id, state::text, source_type::text, quantity INTO v_alloc_group, v_alloc_offer, v_alloc_state, v_alloc_type, v_alloc_quantity
    FROM app.fulfillment_allocations WHERE id = NEW.allocation_id;
  IF v_alloc_type IS DISTINCT FROM 'SUPPLIER' OR v_alloc_state IS DISTINCT FROM 'ACTIVE' OR v_alloc_group IS DISTINCT FROM v_group OR v_alloc_offer IS DISTINCT FROM NEW.offer_id THEN
    RAISE EXCEPTION 'purchase order item outside its supplier allocation' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.quantity > v_alloc_quantity THEN
    RAISE EXCEPTION 'purchase order item exceeds allocation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cost_fils INTO v_cost FROM app.supplier_offer_costs
   WHERE offer_id = NEW.offer_id AND valid_from <= now()::timestamptz(3)
   ORDER BY valid_from DESC, created_at DESC LIMIT 1;
  IF v_cost IS NULL THEN
    RAISE EXCEPTION 'offer has no valid cost' USING ERRCODE = 'check_violation';
  END IF;
  NEW.unit_cost_fils := v_cost;
  NEW.currency := 'KWD';
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_purchase_order_items_before_insert" BEFORE INSERT ON "supplier_purchase_order_items" FOR EACH ROW EXECUTE FUNCTION "supplier_purchase_order_items_before_insert"();

CREATE FUNCTION "supplier_confirmations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_quantity integer;
BEGIN
  PERFORM app.supplier_staff_check(NEW.confirmed_by);
  SELECT quantity INTO v_quantity FROM app.supplier_purchase_order_items WHERE id = NEW.purchase_order_item_id;
  IF NEW.accepted_quantity > v_quantity THEN
    RAISE EXCEPTION 'accepted quantity exceeds requested quantity' USING ERRCODE = 'check_violation';
  END IF;
  NEW.confirmed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_confirmations_before_insert" BEFORE INSERT ON "supplier_confirmations" FOR EACH ROW EXECUTE FUNCTION "supplier_confirmations_before_insert"();

CREATE FUNCTION "supplier_confirmations_apply"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_po uuid;
  v_items integer;
  v_confirmed integer;
  v_full integer;
  v_accepted bigint;
  v_next app.supplier_status;
BEGIN
  SELECT purchase_order_id INTO v_po FROM app.supplier_purchase_order_items WHERE id = NEW.purchase_order_item_id;
  PERFORM 1 FROM app.supplier_purchase_orders WHERE id = v_po FOR UPDATE;
  SELECT count(*), count(c.id), count(*) FILTER (WHERE c.accepted_quantity = i.quantity), coalesce(sum(c.accepted_quantity), 0)
    INTO v_items, v_confirmed, v_full, v_accepted
    FROM app.supplier_purchase_order_items i
    LEFT JOIN app.supplier_confirmations c ON c.purchase_order_item_id = i.id
   WHERE i.purchase_order_id = v_po;
  IF v_confirmed < v_items THEN
    RETURN NULL;
  END IF;
  v_next := CASE WHEN v_full = v_items THEN 'CONFIRMED' WHEN v_accepted = 0 THEN 'REJECTED' ELSE 'PARTIAL' END;
  UPDATE app.supplier_purchase_orders SET status = v_next, updated_at = now() WHERE id = v_po;
  RETURN NULL;
END
$$;
CREATE TRIGGER "supplier_confirmations_apply" AFTER INSERT ON "supplier_confirmations" FOR EACH ROW EXECUTE FUNCTION "supplier_confirmations_apply"();

CREATE FUNCTION "supplier_failures_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_quantity integer;
BEGIN
  PERFORM app.supplier_staff_check(NEW.recorded_by);
  SELECT quantity INTO v_quantity FROM app.supplier_purchase_order_items WHERE id = NEW.purchase_order_item_id;
  IF NEW.affected_quantity > v_quantity THEN
    RAISE EXCEPTION 'affected quantity exceeds requested quantity' USING ERRCODE = 'check_violation';
  END IF;
  NEW.recorded_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_failures_before_insert" BEFORE INSERT ON "supplier_failures" FOR EACH ROW EXECUTE FUNCTION "supplier_failures_before_insert"();

GRANT INSERT ON "supplier_purchase_orders", "supplier_purchase_order_items", "supplier_confirmations", "supplier_failures" TO store_app;
GRANT UPDATE ("status", "updated_at") ON "supplier_purchase_orders" TO store_app;
