CREATE TYPE "fulfillment_source_type" AS ENUM ('WAREHOUSE', 'SUPPLIER');

CREATE TYPE "allocation_state" AS ENUM ('ACTIVE', 'CANCELLED', 'SUPERSEDED');

CREATE TYPE "reservation_status" AS ENUM ('ACTIVE', 'EXTENDED', 'RELEASED', 'CONFIRMED', 'EXPIRED_RECONCILIATION');

ALTER TABLE "stock_movements" ADD COLUMN     "reservation_id" UUID;

CREATE TABLE "order_fulfillment_groups" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "source_type" "fulfillment_source_type" NOT NULL,
    "warehouse_id" UUID,
    "status" "fulfillment_status" NOT NULL DEFAULT 'WAITING_FINANCE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "order_fulfillment_groups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fulfillment_allocations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "group_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "source_type" "fulfillment_source_type" NOT NULL,
    "inventory_id" UUID,
    "quantity" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" "allocation_state" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fulfillment_allocations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "allocation_id" UUID NOT NULL,
    "inventory_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "reservation_status" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "extension_count" INTEGER NOT NULL DEFAULT 0,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "order_fulfillment_groups_order_id_idx" ON "order_fulfillment_groups"("order_id");

CREATE UNIQUE INDEX "order_fulfillment_groups_id_order_id_key" ON "order_fulfillment_groups"("id", "order_id");

CREATE INDEX "fulfillment_allocations_group_id_idx" ON "fulfillment_allocations"("group_id");

CREATE INDEX "fulfillment_allocations_order_item_id_idx" ON "fulfillment_allocations"("order_item_id");

CREATE INDEX "fulfillment_allocations_inventory_id_idx" ON "fulfillment_allocations"("inventory_id");

CREATE UNIQUE INDEX "fulfillment_allocations_id_inventory_id_key" ON "fulfillment_allocations"("id", "inventory_id");

CREATE INDEX "stock_reservations_allocation_id_idx" ON "stock_reservations"("allocation_id");

CREATE INDEX "stock_reservations_inventory_id_status_idx" ON "stock_reservations"("inventory_id", "status");

CREATE INDEX "stock_reservations_status_expires_at_idx" ON "stock_reservations"("status", "expires_at");

CREATE UNIQUE INDEX "inventory_id_variant_id_key" ON "inventory"("id", "variant_id");

CREATE UNIQUE INDEX "order_items_id_variant_id_key" ON "order_items"("id", "variant_id");

CREATE INDEX "stock_movements_reservation_id_idx" ON "stock_movements"("reservation_id");

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "stock_reservations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_fulfillment_groups" ADD CONSTRAINT "order_fulfillment_groups_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_fulfillment_groups" ADD CONSTRAINT "order_fulfillment_groups_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_group_id_order_id_fkey" FOREIGN KEY ("group_id", "order_id") REFERENCES "order_fulfillment_groups"("id", "order_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_order_item_id_variant_id_fkey" FOREIGN KEY ("order_item_id", "variant_id") REFERENCES "order_items"("id", "variant_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_inventory_id_variant_id_fkey" FOREIGN KEY ("inventory_id", "variant_id") REFERENCES "inventory"("id", "variant_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_allocation_id_inventory_id_fkey" FOREIGN KEY ("allocation_id", "inventory_id") REFERENCES "fulfillment_allocations"("id", "inventory_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "order_policies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_fulfillment_groups" ADD CONSTRAINT "order_fulfillment_groups_source_check" CHECK ("source_type" = 'WAREHOUSE' AND "warehouse_id" IS NOT NULL);

ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_quantity_check" CHECK ("quantity" > 0 AND "revision" >= 1);
ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_source_check" CHECK ("source_type" = 'WAREHOUSE' AND "inventory_id" IS NOT NULL);

ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_quantity_check" CHECK ("quantity" > 0 AND "extension_count" >= 0);
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_resolved_check" CHECK (("status" IN ('RELEASED', 'CONFIRMED')) = ("resolved_at" IS NOT NULL));
CREATE UNIQUE INDEX "stock_reservations_holding_allocation_key" ON "stock_reservations"("allocation_id") WHERE "status" IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION');

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reservation_reason_check" CHECK (("reason" IN ('RESERVE', 'RELEASE', 'SALE')) = ("reservation_id" IS NOT NULL));
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reservation_delta_check" CHECK (("reason" <> 'RESERVE' OR ("delta_on_hand" = 0 AND "delta_reserved" > 0)) AND ("reason" <> 'RELEASE' OR ("delta_on_hand" = 0 AND "delta_reserved" < 0)) AND ("reason" <> 'SALE' OR ("delta_on_hand" < 0 AND "delta_reserved" = "delta_on_hand")));
CREATE UNIQUE INDEX "stock_movements_reservation_reserve_key" ON "stock_movements"("reservation_id") WHERE "reason" = 'RESERVE';
CREATE UNIQUE INDEX "stock_movements_reservation_terminal_key" ON "stock_movements"("reservation_id") WHERE "reason" IN ('RELEASE', 'SALE');

CREATE FUNCTION "stock_movements_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.reason IN ('RESERVE', 'RELEASE', 'SALE') AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'reservation movements are written by reservation triggers' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "stock_movements_guard" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_guard"();

CREATE FUNCTION "fulfillment_allocations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_item_order uuid;
  v_item_quantity integer;
  v_group_warehouse uuid;
  v_location_warehouse uuid;
  v_allocated integer;
BEGIN
  PERFORM 1 FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  SELECT v.order_id, i.quantity INTO v_item_order, v_item_quantity
    FROM app.order_items i
    JOIN app.order_versions v ON v.id = i.version_id
   WHERE i.id = NEW.order_item_id;
  IF v_item_order IS DISTINCT FROM NEW.order_id THEN
    RAISE EXCEPTION 'allocation item outside order' USING ERRCODE = 'check_violation';
  END IF;
  SELECT warehouse_id INTO v_group_warehouse FROM app.order_fulfillment_groups WHERE id = NEW.group_id;
  SELECT l.warehouse_id INTO v_location_warehouse
    FROM app.inventory inv
    JOIN app.inventory_locations l ON l.id = inv.location_id
   WHERE inv.id = NEW.inventory_id;
  IF v_location_warehouse IS DISTINCT FROM v_group_warehouse THEN
    RAISE EXCEPTION 'allocation location outside group warehouse' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(quantity), 0) INTO v_allocated
    FROM app.fulfillment_allocations
   WHERE order_item_id = NEW.order_item_id AND state = 'ACTIVE';
  IF v_allocated + NEW.quantity > v_item_quantity THEN
    RAISE EXCEPTION 'allocation exceeds item quantity' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "fulfillment_allocations_before_insert" BEFORE INSERT ON "fulfillment_allocations" FOR EACH ROW EXECUTE FUNCTION "fulfillment_allocations_before_insert"();

CREATE FUNCTION "fulfillment_allocations_before_update"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;
  IF OLD.state <> 'ACTIVE' OR NEW.state NOT IN ('CANCELLED', 'SUPERSEDED') THEN
    RAISE EXCEPTION 'invalid allocation transition' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM app.stock_reservations
     WHERE allocation_id = OLD.id AND status IN ('ACTIVE', 'EXTENDED', 'EXPIRED_RECONCILIATION')
  ) THEN
    RAISE EXCEPTION 'allocation has a holding reservation' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "fulfillment_allocations_before_update" BEFORE UPDATE ON "fulfillment_allocations" FOR EACH ROW EXECUTE FUNCTION "fulfillment_allocations_before_update"();

CREATE FUNCTION "stock_reservations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_alloc app.fulfillment_allocations%ROWTYPE;
  v_order_status app.order_status;
  v_policy_id uuid;
  v_policy app.order_policies%ROWTYPE;
BEGIN
  SELECT * INTO v_alloc FROM app.fulfillment_allocations WHERE id = NEW.allocation_id;
  IF v_alloc.state <> 'ACTIVE' OR v_alloc.quantity <> NEW.quantity THEN
    RAISE EXCEPTION 'reservation must match an active allocation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT o.status, o.policy_id INTO v_order_status, v_policy_id
    FROM app.orders o
   WHERE o.id = v_alloc.order_id;
  SELECT * INTO v_policy FROM app.order_policies WHERE id = v_policy_id;
  IF v_order_status <> 'OPEN' THEN
    RAISE EXCEPTION 'reservation requires an open order' USING ERRCODE = 'check_violation';
  END IF;
  NEW.policy_id := v_policy.id;
  NEW.status := 'ACTIVE';
  NEW.extension_count := 0;
  NEW.resolved_at := NULL;
  NEW.expires_at := now() + make_interval(mins => v_policy.reservation_minutes);
  RETURN NEW;
END
$$;
CREATE TRIGGER "stock_reservations_before_insert" BEFORE INSERT ON "stock_reservations" FOR EACH ROW EXECUTE FUNCTION "stock_reservations_before_insert"();

CREATE FUNCTION "stock_reservations_before_update"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_policy app.order_policies%ROWTYPE;
  v_payment app.payment_status;
BEGIN
  IF NEW.allocation_id <> OLD.allocation_id OR NEW.inventory_id <> OLD.inventory_id
     OR NEW.quantity <> OLD.quantity OR NEW.policy_id <> OLD.policy_id THEN
    RAISE EXCEPTION 'reservation identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.extension_count <> OLD.extension_count THEN
    IF NEW.extension_count <> OLD.extension_count + 1 OR NEW.status <> OLD.status
       OR OLD.status NOT IN ('ACTIVE', 'EXTENDED') THEN
      RAISE EXCEPTION 'invalid reservation extension' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO v_policy FROM app.order_policies WHERE id = OLD.policy_id;
    IF NEW.extension_count > v_policy.max_extensions THEN
      RAISE EXCEPTION 'reservation extension limit reached' USING ERRCODE = 'check_violation';
    END IF;
    NEW.status := 'EXTENDED';
    NEW.expires_at := OLD.expires_at + make_interval(mins => v_policy.extension_minutes);
    RETURN NEW;
  END IF;
  NEW.expires_at := OLD.expires_at;
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD.status IN ('ACTIVE', 'EXTENDED') AND NEW.status IN ('RELEASED', 'CONFIRMED', 'EXPIRED_RECONCILIATION'))
    OR (OLD.status = 'EXPIRED_RECONCILIATION' AND NEW.status IN ('RELEASED', 'CONFIRMED'))
  ) THEN
    RAISE EXCEPTION 'invalid reservation transition' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'CONFIRMED' THEN
    SELECT o.payment_status INTO v_payment
      FROM app.orders o
      JOIN app.fulfillment_allocations a ON a.order_id = o.id
     WHERE a.id = OLD.allocation_id;
    IF v_payment NOT IN ('PAID_VERIFIED', 'OVERPAID') THEN
      RAISE EXCEPTION 'reservation confirmation requires verified payment' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status IN ('RELEASED', 'CONFIRMED') THEN
    NEW.resolved_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "stock_reservations_before_update" BEFORE UPDATE ON "stock_reservations" FOR EACH ROW EXECUTE FUNCTION "stock_reservations_before_update"();

CREATE FUNCTION "stock_reservations_movements"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status NOT IN ('RELEASED', 'CONFIRMED') THEN
    RETURN NULL;
  END IF;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'reservation stock changes need app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id, reservation_id)
    VALUES (NEW.inventory_id, 'reservation:' || NEW.id || ':reserve', 'RESERVE', 0, NEW.quantity, v_actor, NEW.id);
  ELSIF NEW.status = 'RELEASED' THEN
    INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id, reservation_id)
    VALUES (NEW.inventory_id, 'reservation:' || NEW.id || ':release', 'RELEASE', 0, -NEW.quantity, v_actor, NEW.id);
  ELSE
    INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id, reservation_id)
    VALUES (NEW.inventory_id, 'reservation:' || NEW.id || ':sale', 'SALE', -NEW.quantity, -NEW.quantity, v_actor, NEW.id);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "stock_reservations_movements" AFTER INSERT OR UPDATE ON "stock_reservations" FOR EACH ROW EXECUTE FUNCTION "stock_reservations_movements"();

GRANT INSERT ON "order_fulfillment_groups", "fulfillment_allocations", "stock_reservations" TO store_app;
GRANT UPDATE ("status", "updated_at") ON "order_fulfillment_groups" TO store_app;
GRANT UPDATE ("state", "updated_at") ON "fulfillment_allocations" TO store_app;
GRANT UPDATE ("status", "extension_count", "updated_at") ON "stock_reservations" TO store_app;
