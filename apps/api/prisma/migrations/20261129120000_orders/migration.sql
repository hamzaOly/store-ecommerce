CREATE TYPE "delivery_method" AS ENUM ('PICKUP', 'DELIVERY');

CREATE TYPE "order_status" AS ENUM ('OPEN', 'CANCELLED', 'CLOSED');

CREATE TYPE "communication_status" AS ENUM ('ORDER_CREATED', 'AWAITING_WHATSAPP_MESSAGE', 'MESSAGE_MANUALLY_CONFIRMED', 'CONTACT_IN_PROGRESS', 'CONTACT_EXCEPTION');

CREATE TYPE "payment_status" AS ENUM ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER', 'CUSTOMER_CLAIMED_TRANSFER', 'FINANCE_REVIEW', 'PAID_VERIFIED', 'UNDERPAID', 'OVERPAID', 'PAYMENT_EXCEPTION', 'REFUND_DUE', 'PARTIAL_REFUND', 'REFUNDED');

CREATE TYPE "fulfillment_status" AS ENUM ('WAITING_FINANCE', 'SALES_REVIEW', 'AWAITING_SUPPLIER', 'PREPARING', 'READY_FOR_PICKUP', 'READY_FOR_DELIVERY', 'HANDED_OFF', 'DELIVERED', 'PARTIAL_EXCEPTION');

CREATE TYPE "status_domain" AS ENUM ('ORDER', 'COMMUNICATION', 'PAYMENT', 'FULFILLMENT');

CREATE TABLE "carts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID,
    "capability_hash" BYTEA,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "cart_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_policies" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "version" INTEGER NOT NULL,
    "reservation_minutes" INTEGER NOT NULL,
    "extension_minutes" INTEGER NOT NULL,
    "max_extensions" INTEGER NOT NULL,
    "max_open_orders_per_user" INTEGER NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "reference" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "phone_id" UUID NOT NULL,
    "phone_blind_index" BYTEA NOT NULL,
    "checkout_key" TEXT NOT NULL,
    "policy_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'OPEN',
    "communication_status" "communication_status" NOT NULL DEFAULT 'ORDER_CREATED',
    "payment_status" "payment_status" NOT NULL DEFAULT 'AWAITING_WALLET_INSTRUCTIONS',
    "fulfillment_status" "fulfillment_status" NOT NULL DEFAULT 'WAITING_FINANCE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_versions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "delivery_method" "delivery_method" NOT NULL,
    "address_ciphertext" BYTEA,
    "address_key_version" SMALLINT,
    "delivery_fee_notice_version" TEXT,
    "products_total_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "consented_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "version_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "price_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_fils" BIGINT NOT NULL,
    "line_total_fils" BIGINT NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_delivery_locations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "location_ciphertext" BYTEA NOT NULL,
    "key_version" SMALLINT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_delivery_locations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_status_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "domain" "status_domain" NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");

CREATE UNIQUE INDEX "carts_capability_hash_key" ON "carts"("capability_hash");

CREATE INDEX "cart_items_variant_id_idx" ON "cart_items"("variant_id");

CREATE UNIQUE INDEX "cart_items_cart_id_variant_id_key" ON "cart_items"("cart_id", "variant_id");

CREATE UNIQUE INDEX "order_policies_version_key" ON "order_policies"("version");

CREATE UNIQUE INDEX "orders_reference_key" ON "orders"("reference");

CREATE INDEX "orders_user_id_status_idx" ON "orders"("user_id", "status");

CREATE UNIQUE INDEX "orders_user_id_checkout_key_key" ON "orders"("user_id", "checkout_key");

CREATE UNIQUE INDEX "order_versions_order_id_version_number_key" ON "order_versions"("order_id", "version_number");

CREATE INDEX "order_items_variant_id_idx" ON "order_items"("variant_id");

CREATE UNIQUE INDEX "order_items_version_id_variant_id_key" ON "order_items"("version_id", "variant_id");

CREATE INDEX "order_delivery_locations_order_id_recorded_at_idx" ON "order_delivery_locations"("order_id", "recorded_at");

CREATE INDEX "order_status_events_order_id_created_at_idx" ON "order_status_events"("order_id", "created_at");

CREATE UNIQUE INDEX "user_phones_id_user_id_key" ON "user_phones"("id", "user_id");

ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_policies" ADD CONSTRAINT "order_policies_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "orders" ADD CONSTRAINT "orders_phone_id_user_id_fkey" FOREIGN KEY ("phone_id", "user_id") REFERENCES "user_phones"("id", "user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "orders" ADD CONSTRAINT "orders_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "order_policies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "order_versions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "variant_prices"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_delivery_locations" ADD CONSTRAINT "order_delivery_locations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_delivery_locations" ADD CONSTRAINT "order_delivery_locations_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "carts" ADD CONSTRAINT "carts_owner_check" CHECK (("user_id" IS NULL) <> ("capability_hash" IS NULL));
ALTER TABLE "carts" ADD CONSTRAINT "carts_capability_check" CHECK ("capability_hash" IS NULL OR (octet_length("capability_hash") = 32 AND "expires_at" IS NOT NULL));
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_check" CHECK ("quantity" > 0);

ALTER TABLE "order_policies" ADD CONSTRAINT "order_policies_values_check" CHECK ("version" > 0 AND "reservation_minutes" > 0 AND "extension_minutes" > 0 AND "max_extensions" >= 0 AND "max_open_orders_per_user" > 0);

ALTER TABLE "orders" ADD CONSTRAINT "orders_reference_format_check" CHECK ("reference" ~ '^KW-[0-9A-HJKMNP-TV-Z-]+$' AND char_length("reference") BETWEEN 8 AND 20);
ALTER TABLE "orders" ADD CONSTRAINT "orders_phone_blind_index_length_check" CHECK (octet_length("phone_blind_index") = 32);
ALTER TABLE "orders" ADD CONSTRAINT "orders_checkout_key_length_check" CHECK (char_length("checkout_key") BETWEEN 1 AND 100);

ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_number_check" CHECK ("version_number" >= 1);
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_delivery_check" CHECK (("delivery_method" = 'DELIVERY' AND "address_ciphertext" IS NOT NULL AND "address_key_version" IS NOT NULL AND "delivery_fee_notice_version" IS NOT NULL) OR ("delivery_method" = 'PICKUP' AND "address_ciphertext" IS NULL AND "address_key_version" IS NULL AND "delivery_fee_notice_version" IS NULL));
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_address_check" CHECK (("address_ciphertext" IS NULL OR octet_length("address_ciphertext") > 28) AND ("address_key_version" IS NULL OR "address_key_version" > 0) AND ("delivery_fee_notice_version" IS NULL OR char_length("delivery_fee_notice_version") BETWEEN 1 AND 64));
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_consent_check" CHECK ("version_number" = 1 OR "consented_at" IS NOT NULL);
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_total_check" CHECK ("products_total_fils" >= 0 AND "currency" = 'KWD');

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amount_check" CHECK ("quantity" > 0 AND "unit_price_fils" >= 0 AND "line_total_fils" = "unit_price_fils" * "quantity");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_snapshot_check" CHECK (char_length("sku") BETWEEN 1 AND 64 AND char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);

ALTER TABLE "order_delivery_locations" ADD CONSTRAINT "order_delivery_locations_cipher_check" CHECK (octet_length("location_ciphertext") > 28 AND "key_version" > 0);

ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_status_check" CHECK (char_length("to_status") BETWEEN 1 AND 64 AND ("from_status" IS NULL OR char_length("from_status") BETWEEN 1 AND 64));

CREATE FUNCTION "orders_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_index bytea;
  v_policy app.order_policies%ROWTYPE;
  v_open integer;
BEGIN
  SELECT phone_blind_index INTO v_index
    FROM app.user_phones
   WHERE id = NEW.phone_id
     AND user_id = NEW.user_id
     AND verified_at IS NOT NULL
     AND removed_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order phone not verified' USING ERRCODE = 'check_violation';
  END IF;
  NEW.phone_blind_index := v_index;
  SELECT * INTO v_policy
    FROM app.order_policies
   WHERE active_from <= now()
   ORDER BY active_from DESC, version DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no active order policy' USING ERRCODE = 'check_violation';
  END IF;
  NEW.policy_id := v_policy.id;
  PERFORM pg_advisory_xact_lock(hashtext('app.orders.open'), hashtext(NEW.user_id::text));
  SELECT count(*) INTO v_open FROM app.orders WHERE user_id = NEW.user_id AND status = 'OPEN';
  IF v_open >= v_policy.max_open_orders_per_user THEN
    RAISE EXCEPTION 'open order limit reached' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_before_insert" BEFORE INSERT ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_before_insert"();

CREATE FUNCTION "orders_status_history"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.order_status_events (order_id, domain, from_status, to_status, actor_id) VALUES
      (NEW.id, 'ORDER', NULL, NEW.status::text, v_actor),
      (NEW.id, 'COMMUNICATION', NULL, NEW.communication_status::text, v_actor),
      (NEW.id, 'PAYMENT', NULL, NEW.payment_status::text, v_actor),
      (NEW.id, 'FULFILLMENT', NULL, NEW.fulfillment_status::text, v_actor);
    RETURN NULL;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO app.order_status_events (order_id, domain, from_status, to_status, actor_id)
    VALUES (NEW.id, 'ORDER', OLD.status::text, NEW.status::text, v_actor);
  END IF;
  IF NEW.communication_status IS DISTINCT FROM OLD.communication_status THEN
    INSERT INTO app.order_status_events (order_id, domain, from_status, to_status, actor_id)
    VALUES (NEW.id, 'COMMUNICATION', OLD.communication_status::text, NEW.communication_status::text, v_actor);
  END IF;
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    INSERT INTO app.order_status_events (order_id, domain, from_status, to_status, actor_id)
    VALUES (NEW.id, 'PAYMENT', OLD.payment_status::text, NEW.payment_status::text, v_actor);
  END IF;
  IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    INSERT INTO app.order_status_events (order_id, domain, from_status, to_status, actor_id)
    VALUES (NEW.id, 'FULFILLMENT', OLD.fulfillment_status::text, NEW.fulfillment_status::text, v_actor);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "orders_status_history" AFTER INSERT OR UPDATE ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_status_history"();

CREATE FUNCTION "order_versions_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_order app.orders%ROWTYPE;
  v_last integer;
BEGIN
  SELECT * INTO v_order FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_order.status <> 'OPEN' OR v_order.payment_status NOT IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER') THEN
    RAISE EXCEPTION 'order version not allowed in current state' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(max(version_number), 0) INTO v_last FROM app.order_versions WHERE order_id = NEW.order_id;
  IF NEW.version_number <> v_last + 1 THEN
    RAISE EXCEPTION 'order version number out of sequence' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "order_versions_before_insert" BEFORE INSERT ON "order_versions" FOR EACH ROW EXECUTE FUNCTION "order_versions_before_insert"();

CREATE FUNCTION "order_versions_check_total"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_version uuid;
  v_total bigint;
  v_created timestamptz;
  v_sum bigint;
  v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'order_versions' THEN
    v_version := NEW.id;
  ELSE
    v_version := NEW.version_id;
  END IF;
  SELECT products_total_fils, created_at INTO v_total, v_created FROM app.order_versions WHERE id = v_version;
  IF TG_TABLE_NAME = 'order_items' AND v_created <> now()::timestamptz(3) THEN
    RAISE EXCEPTION 'order items only with their version' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(line_total_fils), 0), count(*) INTO v_sum, v_count FROM app.order_items WHERE version_id = v_version;
  IF v_count = 0 OR v_sum <> v_total THEN
    RAISE EXCEPTION 'order version total mismatch' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER "order_versions_total" AFTER INSERT ON "order_versions" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "order_versions_check_total"();
CREATE CONSTRAINT TRIGGER "order_items_total" AFTER INSERT ON "order_items" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "order_versions_check_total"();

GRANT INSERT ON "carts", "cart_items", "order_policies", "orders", "order_versions", "order_items", "order_delivery_locations" TO store_app;
GRANT DELETE ON "carts", "cart_items" TO store_app;
GRANT UPDATE ("user_id", "capability_hash", "expires_at", "updated_at") ON "carts" TO store_app;
GRANT UPDATE ("quantity", "updated_at") ON "cart_items" TO store_app;
GRANT UPDATE ("status", "communication_status", "payment_status", "fulfillment_status", "updated_at") ON "orders" TO store_app;
