CREATE FUNCTION "supplier_offers_source_mode"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  mode "fulfillment_mode";
BEGIN
  IF NEW."active" THEN
    SELECT "fulfillment_mode" INTO mode FROM "product_variants" WHERE "id" = NEW."variant_id" FOR SHARE;
    IF mode = 'WAREHOUSE' THEN
      RAISE EXCEPTION 'warehouse variant cannot have an active supplier offer' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "supplier_offers_source_mode" BEFORE INSERT OR UPDATE OF "active", "variant_id" ON "supplier_offers" FOR EACH ROW EXECUTE FUNCTION "supplier_offers_source_mode"();

CREATE FUNCTION "inventory_source_mode"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  mode "fulfillment_mode";
BEGIN
  SELECT "fulfillment_mode" INTO mode FROM "product_variants" WHERE "id" = NEW."variant_id";
  IF mode = 'DROPSHIPPING' THEN
    RAISE EXCEPTION 'dropshipping variant cannot hold stock' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "inventory_source_mode" BEFORE INSERT ON "inventory" FOR EACH ROW EXECUTE FUNCTION "inventory_source_mode"();

CREATE FUNCTION "stock_movements_source_mode"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  mode "fulfillment_mode";
BEGIN
  SELECT v."fulfillment_mode" INTO mode
    FROM "inventory" i JOIN "product_variants" v ON v."id" = i."variant_id"
    WHERE i."id" = NEW."inventory_id" FOR SHARE OF v;
  IF mode = 'DROPSHIPPING' THEN
    RAISE EXCEPTION 'dropshipping variant cannot hold stock' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "stock_movements_source_mode" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_source_mode"();

CREATE FUNCTION "product_variants_mode_change"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW."fulfillment_mode" = 'WAREHOUSE'
     AND EXISTS (SELECT 1 FROM "supplier_offers" WHERE "variant_id" = NEW."id" AND "active") THEN
    RAISE EXCEPTION 'variant still has an active supplier offer' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."fulfillment_mode" = 'DROPSHIPPING'
     AND EXISTS (SELECT 1 FROM "inventory" WHERE "variant_id" = NEW."id" AND "on_hand" > 0) THEN
    RAISE EXCEPTION 'variant still holds stock' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "product_variants_mode_change" BEFORE UPDATE OF "fulfillment_mode" ON "product_variants" FOR EACH ROW WHEN (OLD."fulfillment_mode" IS DISTINCT FROM NEW."fulfillment_mode") EXECUTE FUNCTION "product_variants_mode_change"();
