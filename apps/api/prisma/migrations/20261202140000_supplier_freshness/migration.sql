CREATE TABLE "supplier_availability_observations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "offer_id" UUID NOT NULL,
    "status" "availability_result" NOT NULL,
    "quantity" INTEGER,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "operation_key" TEXT NOT NULL,
    "source_note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "supplier_availability_observations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "supplier_availability_observations_operation_key_key" ON "supplier_availability_observations"("operation_key");
CREATE INDEX "supplier_availability_observations_offer_id_observed_at_idx" ON "supplier_availability_observations"("offer_id", "observed_at");

ALTER TABLE "supplier_availability_observations" ADD CONSTRAINT "supplier_availability_observations_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "supplier_offers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "supplier_availability_observations" ADD CONSTRAINT "supplier_availability_observations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "supplier_availability_observations" ADD CONSTRAINT "supplier_availability_observations_quantity_check" CHECK (("status" = 'PARTIAL') = ("quantity" IS NOT NULL) AND ("quantity" IS NULL OR "quantity" > 0));
ALTER TABLE "supplier_availability_observations" ADD CONSTRAINT "supplier_availability_observations_window_check" CHECK ("valid_until" > "observed_at");
ALTER TABLE "supplier_availability_observations" ADD CONSTRAINT "supplier_availability_observations_text_check" CHECK (char_length("operation_key") BETWEEN 1 AND 200 AND ("source_note" IS NULL OR char_length("source_note") <= 1000));

ALTER TABLE "supplier_offer_costs" ADD COLUMN "valid_until" TIMESTAMPTZ(3);
ALTER TABLE "supplier_offer_costs" ADD CONSTRAINT "supplier_offer_costs_window_check" CHECK ("valid_until" IS NULL OR "valid_until" > "valid_from");

CREATE TRIGGER "supplier_availability_observations_append_only" BEFORE UPDATE ON "supplier_availability_observations" FOR EACH ROW EXECUTE FUNCTION "append_only_reject"();

CREATE FUNCTION "supplier_availability_observations_rules"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' THEN
    IF NEW."created_by" IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
      RAISE EXCEPTION 'observation author must be app.actor_id' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."observed_at" > clock_timestamp() THEN
      RAISE EXCEPTION 'observation is in the future' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."valid_until" <= clock_timestamp() THEN
      RAISE EXCEPTION 'observation already expired' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM "supplier_offers" WHERE "id" = NEW."offer_id" FOR NO KEY UPDATE;
    IF EXISTS (SELECT 1 FROM "supplier_availability_observations" WHERE "offer_id" = NEW."offer_id" AND "observed_at" >= NEW."observed_at") THEN
      RAISE EXCEPTION 'observation must be later than the latest' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "supplier_availability_observations_rules" BEFORE INSERT ON "supplier_availability_observations" FOR EACH ROW EXECUTE FUNCTION "supplier_availability_observations_rules"();

GRANT INSERT ON "supplier_availability_observations" TO store_app;

CREATE FUNCTION "offer_eligibility"(p_offer uuid, p_at timestamptz DEFAULT clock_timestamp()) RETURNS TABLE ("eligible" boolean, "reason" text) LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  WITH o AS (
    SELECT so."active", s."status" AS supplier_status, v."fulfillment_mode", v."status" AS variant_status
      FROM "supplier_offers" so
      JOIN "suppliers" s ON s."id" = so."supplier_id"
      JOIN "product_variants" v ON v."id" = so."variant_id"
     WHERE so."id" = p_offer),
  a AS (
    SELECT "status", "valid_until" FROM "supplier_availability_observations"
     WHERE "offer_id" = p_offer AND "observed_at" <= p_at ORDER BY "observed_at" DESC LIMIT 1),
  c AS (
    SELECT "valid_until" FROM "supplier_offer_costs"
     WHERE "offer_id" = p_offer AND "valid_from" <= p_at ORDER BY "valid_from" DESC LIMIT 1)
  SELECT r.reason = 'eligible', r.reason
    FROM (SELECT CASE
      WHEN NOT EXISTS (SELECT 1 FROM o) THEN 'offer_missing'
      WHEN NOT (SELECT "active" FROM o) THEN 'offer_inactive'
      WHEN (SELECT supplier_status FROM o) <> 'ACTIVE' THEN 'supplier_inactive'
      WHEN (SELECT variant_status FROM o) <> 'ACTIVE' OR (SELECT "fulfillment_mode" FROM o) = 'WAREHOUSE' THEN 'variant_not_sourced'
      WHEN NOT EXISTS (SELECT 1 FROM a) THEN 'no_availability'
      WHEN (SELECT "valid_until" FROM a) <= p_at THEN 'availability_stale'
      WHEN (SELECT "status" FROM a) NOT IN ('AVAILABLE', 'PARTIAL') THEN 'unavailable'
      WHEN NOT EXISTS (SELECT 1 FROM c) THEN 'no_cost'
      WHEN (SELECT "valid_until" FROM c) IS NULL OR (SELECT "valid_until" FROM c) <= p_at THEN 'cost_stale'
      ELSE 'eligible' END AS reason) r
$$;

GRANT EXECUTE ON FUNCTION "offer_eligibility"(uuid, timestamptz) TO store_app;
