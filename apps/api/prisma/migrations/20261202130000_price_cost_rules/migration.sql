INSERT INTO "permissions" ("code") VALUES ('costs:edit');

INSERT INTO "role_family_permissions" ("family", "permission_id")
SELECT 'STORE_OWNER'::"role_family", "id" FROM "permissions" WHERE "code" = 'costs:edit';

CREATE FUNCTION "price_cost_author"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator'
     AND NEW."created_by" IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'price or cost author must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "variant_prices_author" BEFORE INSERT ON "variant_prices" FOR EACH ROW EXECUTE FUNCTION "price_cost_author"();
CREATE TRIGGER "product_costs_author" BEFORE INSERT ON "product_costs" FOR EACH ROW EXECUTE FUNCTION "price_cost_author"();
CREATE TRIGGER "supplier_offer_costs_author" BEFORE INSERT ON "supplier_offer_costs" FOR EACH ROW EXECUTE FUNCTION "price_cost_author"();

CREATE FUNCTION "variant_prices_ordered"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator'
     AND EXISTS (SELECT 1 FROM "variant_prices" WHERE "variant_id" = NEW."variant_id" AND "valid_from" >= NEW."valid_from") THEN
    RAISE EXCEPTION 'version must be later than the latest' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION "product_costs_ordered"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator'
     AND EXISTS (SELECT 1 FROM "product_costs" WHERE "variant_id" = NEW."variant_id" AND "valid_from" >= NEW."valid_from") THEN
    RAISE EXCEPTION 'version must be later than the latest' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION "supplier_offer_costs_ordered"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator'
     AND EXISTS (SELECT 1 FROM "supplier_offer_costs" WHERE "offer_id" = NEW."offer_id" AND "valid_from" >= NEW."valid_from") THEN
    RAISE EXCEPTION 'version must be later than the latest' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "variant_prices_ordered" BEFORE INSERT ON "variant_prices" FOR EACH ROW EXECUTE FUNCTION "variant_prices_ordered"();
CREATE TRIGGER "product_costs_ordered" BEFORE INSERT ON "product_costs" FOR EACH ROW EXECUTE FUNCTION "product_costs_ordered"();
CREATE TRIGGER "supplier_offer_costs_ordered" BEFORE INSERT ON "supplier_offer_costs" FOR EACH ROW EXECUTE FUNCTION "supplier_offer_costs_ordered"();
