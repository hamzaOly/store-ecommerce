CREATE TYPE "catalog_status" AS ENUM ('ACTIVE', 'ARCHIVED');

CREATE TYPE "fulfillment_mode" AS ENUM ('WAREHOUSE', 'DROPSHIPPING', 'HYBRID');

CREATE TYPE "image_scan_status" AS ENUM ('PENDING', 'CLEAN', 'REJECTED');

CREATE TYPE "operational_status" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TYPE "stock_movement_reason" AS ENUM ('INITIAL', 'RECEIPT', 'ADJUSTMENT');

CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "parent_id" UUID,
    "slug" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "status" "catalog_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "category_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "description_ar" TEXT NOT NULL,
    "description_en" TEXT NOT NULL,
    "status" "catalog_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_variants" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "fulfillment_mode" "fulfillment_mode" NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "status" "catalog_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_images" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "object_key" TEXT NOT NULL,
    "derivative_key" TEXT,
    "position" INTEGER NOT NULL,
    "scan_status" "image_scan_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "variant_prices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "amount_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "variant_prices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "warehouses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "address_text" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "status" "operational_status" NOT NULL DEFAULT 'INACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_locations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "warehouse_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "status" "operational_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_locations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "inventory_id" UUID NOT NULL,
    "operation_key" TEXT NOT NULL,
    "reason" "stock_movement_reason" NOT NULL,
    "delta_on_hand" INTEGER NOT NULL,
    "delta_reserved" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_location_grants" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_location_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

CREATE INDEX "categories_parent_id_idx" ON "categories"("parent_id");

CREATE UNIQUE INDEX "products_slug_key" ON "products"("slug");

CREATE INDEX "products_category_id_idx" ON "products"("category_id");

CREATE UNIQUE INDEX "product_variants_sku_key" ON "product_variants"("sku");

CREATE INDEX "product_variants_product_id_idx" ON "product_variants"("product_id");

CREATE UNIQUE INDEX "product_variants_id_product_id_key" ON "product_variants"("id", "product_id");

CREATE UNIQUE INDEX "product_images_object_key_key" ON "product_images"("object_key");

CREATE INDEX "product_images_product_id_idx" ON "product_images"("product_id");

CREATE INDEX "product_images_variant_id_idx" ON "product_images"("variant_id");

CREATE UNIQUE INDEX "variant_prices_variant_id_valid_from_key" ON "variant_prices"("variant_id", "valid_from");

CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

CREATE UNIQUE INDEX "inventory_locations_warehouse_id_code_key" ON "inventory_locations"("warehouse_id", "code");

CREATE INDEX "inventory_location_id_idx" ON "inventory"("location_id");

CREATE UNIQUE INDEX "inventory_variant_id_location_id_key" ON "inventory"("variant_id", "location_id");

CREATE UNIQUE INDEX "stock_movements_operation_key_key" ON "stock_movements"("operation_key");

CREATE INDEX "stock_movements_inventory_id_created_at_idx" ON "stock_movements"("inventory_id", "created_at");

CREATE INDEX "user_location_grants_user_id_idx" ON "user_location_grants"("user_id");

CREATE INDEX "user_location_grants_location_id_idx" ON "user_location_grants"("location_id");

ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "product_images" ADD CONSTRAINT "product_images_variant_id_product_id_fkey" FOREIGN KEY ("variant_id", "product_id") REFERENCES "product_variants"("id", "product_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "variant_prices" ADD CONSTRAINT "variant_prices_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "variant_prices" ADD CONSTRAINT "variant_prices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "inventory" ADD CONSTRAINT "inventory_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "inventory" ADD CONSTRAINT "inventory_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "categories" ADD CONSTRAINT "categories_not_self_parent_check" CHECK ("parent_id" IS NULL OR "parent_id" <> "id");
ALTER TABLE "categories" ADD CONSTRAINT "categories_slug_format_check" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 120);
ALTER TABLE "categories" ADD CONSTRAINT "categories_name_length_check" CHECK (char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);

ALTER TABLE "products" ADD CONSTRAINT "products_slug_format_check" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 120);
ALTER TABLE "products" ADD CONSTRAINT "products_name_length_check" CHECK (char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);
ALTER TABLE "products" ADD CONSTRAINT "products_description_length_check" CHECK (char_length("description_ar") <= 10000 AND char_length("description_en") <= 10000);

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_sku_format_check" CHECK ("sku" ~ '^[A-Z0-9][A-Z0-9-]{1,63}$');
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_attributes_object_check" CHECK (jsonb_typeof("attributes") = 'object');

ALTER TABLE "product_images" ADD CONSTRAINT "product_images_position_check" CHECK ("position" >= 0);
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_key_length_check" CHECK (char_length("object_key") BETWEEN 1 AND 512 AND ("derivative_key" IS NULL OR char_length("derivative_key") BETWEEN 1 AND 512));

ALTER TABLE "variant_prices" ADD CONSTRAINT "variant_prices_amount_check" CHECK ("amount_fils" >= 0);
ALTER TABLE "variant_prices" ADD CONSTRAINT "variant_prices_currency_check" CHECK ("currency" = 'KWD');

ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_code_format_check" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9-]{1,31}$');
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_name_length_check" CHECK (char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_coordinates_check" CHECK (("latitude" IS NULL) = ("longitude" IS NULL) AND ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90) AND ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180));
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_contact_format_check" CHECK (("contact_phone" IS NULL OR "contact_phone" ~ '^\+[1-9][0-9]{6,14}$') AND ("contact_email" IS NULL OR "contact_email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_active_readiness_check" CHECK ("status" <> 'ACTIVE' OR ("address_text" IS NOT NULL AND "contact_phone" IS NOT NULL AND "contact_email" IS NOT NULL));
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_version_check" CHECK ("version" > 0);

ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_code_format_check" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9-]{0,31}$');

ALTER TABLE "inventory" ADD CONSTRAINT "inventory_balance_check" CHECK ("on_hand" >= 0 AND "reserved" >= 0 AND "reserved" <= "on_hand");

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_nonzero_check" CHECK ("delta_on_hand" <> 0 OR "delta_reserved" <> 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_unreserved_reason_check" CHECK ("reason" NOT IN ('INITIAL', 'RECEIPT', 'ADJUSTMENT') OR "delta_reserved" = 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inbound_reason_check" CHECK ("reason" NOT IN ('INITIAL', 'RECEIPT') OR "delta_on_hand" > 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_text_length_check" CHECK (char_length("operation_key") BETWEEN 1 AND 200 AND ("note" IS NULL OR char_length("note") <= 1000));

ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_no_self_grant_check" CHECK ("granted_by" <> "user_id");
ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_revocation_pair_check" CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL));
ALTER TABLE "user_location_grants" ADD CONSTRAINT "user_location_grants_revoked_at_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "granted_at");
CREATE UNIQUE INDEX "user_location_grants_active_key" ON "user_location_grants"("user_id", "location_id") WHERE "revoked_at" IS NULL;

CREATE FUNCTION "categories_prevent_cycle"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('app.categories.parent_id'));
  IF EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT c.parent_id FROM app.categories c JOIN ancestors a ON c.id = a.id WHERE c.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'category cycle' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "categories_prevent_cycle" BEFORE INSERT OR UPDATE OF "parent_id" ON "categories" FOR EACH ROW EXECUTE FUNCTION "categories_prevent_cycle"();

CREATE FUNCTION "stock_movements_apply"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  UPDATE app.inventory
     SET on_hand = on_hand + NEW.delta_on_hand,
         reserved = reserved + NEW.delta_reserved,
         updated_at = now()
   WHERE id = NEW.inventory_id;
  RETURN NULL;
END
$$;
CREATE TRIGGER "stock_movements_apply" AFTER INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_apply"();

GRANT INSERT ON "categories", "products", "product_variants", "product_images", "variant_prices", "warehouses", "inventory_locations", "stock_movements", "user_location_grants" TO store_app;
GRANT INSERT ("variant_id", "location_id") ON "inventory" TO store_app;
GRANT UPDATE ("parent_id", "slug", "name_ar", "name_en", "status", "updated_at") ON "categories" TO store_app;
GRANT UPDATE ("category_id", "slug", "name_ar", "name_en", "description_ar", "description_en", "status", "updated_at") ON "products" TO store_app;
GRANT UPDATE ("fulfillment_mode", "attributes", "status", "updated_at") ON "product_variants" TO store_app;
GRANT UPDATE ("derivative_key", "position", "scan_status") ON "product_images" TO store_app;
GRANT UPDATE ("name_ar", "name_en", "address_text", "latitude", "longitude", "contact_phone", "contact_email", "status", "version", "updated_at") ON "warehouses" TO store_app;
GRANT UPDATE ("status") ON "inventory_locations" TO store_app;
GRANT UPDATE ("revoked_by", "revoked_at") ON "user_location_grants" TO store_app;
