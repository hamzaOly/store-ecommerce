CREATE FUNCTION "inventory_locations_deactivation"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "inventory" WHERE "location_id" = NEW."id" AND "on_hand" > 0) THEN
    RAISE EXCEPTION 'location still holds stock' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "inventory_locations_deactivation" BEFORE UPDATE OF "status" ON "inventory_locations" FOR EACH ROW WHEN (NEW."status" = 'INACTIVE' AND OLD."status" <> 'INACTIVE') EXECUTE FUNCTION "inventory_locations_deactivation"();

CREATE FUNCTION "warehouses_deactivation"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "inventory" i JOIN "inventory_locations" l ON l."id" = i."location_id"
     WHERE l."warehouse_id" = NEW."id" AND i."on_hand" > 0
  ) THEN
    RAISE EXCEPTION 'warehouse still holds stock' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "warehouses_deactivation" BEFORE UPDATE OF "status" ON "warehouses" FOR EACH ROW WHEN (NEW."status" = 'INACTIVE' AND OLD."status" <> 'INACTIVE') EXECUTE FUNCTION "warehouses_deactivation"();

CREATE FUNCTION "stock_movements_location_active"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  state "operational_status";
BEGIN
  IF NEW."delta_on_hand" > 0 THEN
    SELECT l."status" INTO state
      FROM "inventory" i JOIN "inventory_locations" l ON l."id" = i."location_id"
     WHERE i."id" = NEW."inventory_id" FOR SHARE OF l;
    IF state = 'INACTIVE' THEN
      RAISE EXCEPTION 'location is not active' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "stock_movements_location_active" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_location_active"();
