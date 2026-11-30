CREATE TYPE "availability_result" AS ENUM ('AVAILABLE', 'PARTIAL', 'UNAVAILABLE', 'UNKNOWN');

ALTER TABLE "fulfillment_allocations" ADD COLUMN     "offer_id" UUID;

ALTER TABLE "order_fulfillment_groups" ADD COLUMN     "supplier_id" UUID;

CREATE TABLE "suppliers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "status" "operational_status" NOT NULL DEFAULT 'INACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_offers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "supplier_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "external_sku" TEXT NOT NULL,
    "lead_time_days" INTEGER NOT NULL,
    "min_quantity" INTEGER NOT NULL DEFAULT 1,
    "max_quantity" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_offers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_offer_costs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "offer_id" UUID NOT NULL,
    "cost_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_offer_costs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_availability_checks" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "requested_quantity" INTEGER NOT NULL,
    "result" "availability_result" NOT NULL,
    "available_quantity" INTEGER,
    "checked_by" UUID NOT NULL,
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_availability_checks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "suppliers_code_key" ON "suppliers"("code");

CREATE INDEX "supplier_offers_variant_id_idx" ON "supplier_offers"("variant_id");

CREATE UNIQUE INDEX "supplier_offers_supplier_id_variant_id_key" ON "supplier_offers"("supplier_id", "variant_id");

CREATE UNIQUE INDEX "supplier_offers_supplier_id_external_sku_key" ON "supplier_offers"("supplier_id", "external_sku");

CREATE UNIQUE INDEX "supplier_offers_id_variant_id_key" ON "supplier_offers"("id", "variant_id");

CREATE INDEX "supplier_offer_costs_offer_id_valid_from_idx" ON "supplier_offer_costs"("offer_id", "valid_from");

CREATE INDEX "supplier_availability_checks_order_id_checked_at_idx" ON "supplier_availability_checks"("order_id", "checked_at");

ALTER TABLE "order_fulfillment_groups" ADD CONSTRAINT "order_fulfillment_groups_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_offer_id_variant_id_fkey" FOREIGN KEY ("offer_id", "variant_id") REFERENCES "supplier_offers"("id", "variant_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_offer_costs" ADD CONSTRAINT "supplier_offer_costs_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_offer_costs" ADD CONSTRAINT "supplier_offer_costs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_availability_checks" ADD CONSTRAINT "supplier_availability_checks_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_availability_checks" ADD CONSTRAINT "supplier_availability_checks_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "supplier_availability_checks" ADD CONSTRAINT "supplier_availability_checks_checked_by_fkey" FOREIGN KEY ("checked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_fulfillment_groups" DROP CONSTRAINT "order_fulfillment_groups_source_check";
ALTER TABLE "order_fulfillment_groups" ADD CONSTRAINT "order_fulfillment_groups_source_check" CHECK (("source_type" = 'WAREHOUSE' AND "warehouse_id" IS NOT NULL AND "supplier_id" IS NULL) OR ("source_type" = 'SUPPLIER' AND "supplier_id" IS NOT NULL AND "warehouse_id" IS NULL));
ALTER TABLE "fulfillment_allocations" DROP CONSTRAINT "fulfillment_allocations_source_check";
ALTER TABLE "fulfillment_allocations" ADD CONSTRAINT "fulfillment_allocations_source_check" CHECK (("source_type" = 'WAREHOUSE' AND "inventory_id" IS NOT NULL AND "offer_id" IS NULL) OR ("source_type" = 'SUPPLIER' AND "offer_id" IS NOT NULL AND "inventory_id" IS NULL));

ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_values_check" CHECK (char_length("code") BETWEEN 1 AND 64 AND char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_contact_format_check" CHECK (("contact_phone" IS NULL OR "contact_phone" ~ '^\+[1-9][0-9]{6,14}$') AND ("contact_email" IS NULL OR "contact_email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_values_check" CHECK (char_length("external_sku") BETWEEN 1 AND 64 AND "lead_time_days" >= 0 AND "min_quantity" >= 1 AND ("max_quantity" IS NULL OR "max_quantity" >= "min_quantity"));
ALTER TABLE "supplier_offer_costs" ADD CONSTRAINT "supplier_offer_costs_amount_check" CHECK ("cost_fils" > 0 AND "currency" = 'KWD');
ALTER TABLE "supplier_availability_checks" ADD CONSTRAINT "supplier_availability_checks_quantity_check" CHECK ("requested_quantity" > 0 AND (("result" = 'PARTIAL') = ("available_quantity" IS NOT NULL)) AND ("available_quantity" IS NULL OR ("available_quantity" >= 1 AND "available_quantity" < "requested_quantity")));

CREATE OR REPLACE FUNCTION "fulfillment_allocations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_item_order uuid;
  v_item_quantity integer;
  v_item_version integer;
  v_current_version integer;
  v_group_type text;
  v_group_warehouse uuid;
  v_group_supplier uuid;
  v_location_warehouse uuid;
  v_offer_supplier uuid;
  v_offer_active boolean;
  v_supplier_status text;
  v_allocated integer;
BEGIN
  PERFORM 1 FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  SELECT v.order_id, i.quantity, v.version_number INTO v_item_order, v_item_quantity, v_item_version
    FROM app.order_items i
    JOIN app.order_versions v ON v.id = i.version_id
   WHERE i.id = NEW.order_item_id;
  IF v_item_order IS DISTINCT FROM NEW.order_id THEN
    RAISE EXCEPTION 'allocation item outside order' USING ERRCODE = 'check_violation';
  END IF;
  SELECT max(version_number) INTO v_current_version FROM app.order_versions WHERE order_id = NEW.order_id;
  IF v_item_version IS DISTINCT FROM v_current_version THEN
    RAISE EXCEPTION 'allocation item outside current order version' USING ERRCODE = 'check_violation';
  END IF;
  SELECT source_type::text, warehouse_id, supplier_id INTO v_group_type, v_group_warehouse, v_group_supplier
    FROM app.order_fulfillment_groups WHERE id = NEW.group_id;
  IF v_group_type IS DISTINCT FROM NEW.source_type::text THEN
    RAISE EXCEPTION 'allocation source differs from group' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.source_type = 'WAREHOUSE' THEN
    SELECT l.warehouse_id INTO v_location_warehouse
      FROM app.inventory inv
      JOIN app.inventory_locations l ON l.id = inv.location_id
     WHERE inv.id = NEW.inventory_id;
    IF v_location_warehouse IS DISTINCT FROM v_group_warehouse THEN
      RAISE EXCEPTION 'allocation location outside group warehouse' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    SELECT o.supplier_id, o.active, s.status::text INTO v_offer_supplier, v_offer_active, v_supplier_status
      FROM app.supplier_offers o
      JOIN app.suppliers s ON s.id = o.supplier_id
     WHERE o.id = NEW.offer_id;
    IF v_offer_supplier IS DISTINCT FROM v_group_supplier OR v_offer_active IS NOT TRUE OR v_supplier_status IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'allocation offer not active for group supplier' USING ERRCODE = 'check_violation';
    END IF;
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

CREATE FUNCTION "supplier_availability_checks_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.checked_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'checker must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.checked_by AND ur.revoked_at IS NULL AND r.family = 'SALES'
  ) THEN
    RAISE EXCEPTION 'checker lacks an active sales role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id;
  IF v_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'order is not open' USING ERRCODE = 'check_violation';
  END IF;
  NEW.checked_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "supplier_availability_checks_before_insert" BEFORE INSERT ON "supplier_availability_checks" FOR EACH ROW EXECUTE FUNCTION "supplier_availability_checks_before_insert"();

GRANT INSERT ON "suppliers", "supplier_offers", "supplier_offer_costs", "supplier_availability_checks" TO store_app;
GRANT UPDATE ("name_ar", "name_en", "contact_phone", "contact_email", "status", "updated_at") ON "suppliers" TO store_app;
GRANT UPDATE ("lead_time_days", "min_quantity", "max_quantity", "active", "updated_at") ON "supplier_offers" TO store_app;
