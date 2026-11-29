CREATE TYPE "posting_kind" AS ENUM ('CUSTOMER_RECEIPT', 'CUSTOMER_REFUND', 'STORE_EXPENSE');

CREATE TABLE "financial_postings" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "posting_key" TEXT NOT NULL,
    "kind" "posting_kind" NOT NULL,
    "amount_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "order_id" UUID,
    "verification_id" UUID,
    "refund_request_id" UUID,
    "reversal_of" UUID,
    "description" TEXT,
    "evidence_object_key" TEXT,
    "evidence_sha256" BYTEA,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_postings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_costs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "cost_fils" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'KWD',
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_costs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "financial_postings_posting_key_key" ON "financial_postings"("posting_key");

CREATE UNIQUE INDEX "financial_postings_reversal_of_key" ON "financial_postings"("reversal_of");

CREATE INDEX "financial_postings_order_id_created_at_idx" ON "financial_postings"("order_id", "created_at");

CREATE INDEX "financial_postings_kind_created_at_idx" ON "financial_postings"("kind", "created_at");

CREATE INDEX "product_costs_variant_id_valid_from_idx" ON "product_costs"("variant_id", "valid_from");

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "wallet_credit_verifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_refund_request_id_fkey" FOREIGN KEY ("refund_request_id") REFERENCES "refund_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_reversal_of_fkey" FOREIGN KEY ("reversal_of") REFERENCES "financial_postings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_values_check" CHECK ("amount_fils" <> 0 AND "currency" = 'KWD' AND char_length("posting_key") BETWEEN 1 AND 200 AND "posting_key" = btrim("posting_key"));
ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_kind_check" CHECK (("reversal_of" IS NOT NULL AND "description" IS NOT NULL AND "recorded_by" IS NOT NULL) OR ("reversal_of" IS NULL AND (("kind" = 'CUSTOMER_RECEIPT' AND "amount_fils" > 0 AND "verification_id" IS NOT NULL) OR ("kind" = 'CUSTOMER_REFUND' AND "amount_fils" < 0 AND "refund_request_id" IS NOT NULL) OR ("kind" = 'STORE_EXPENSE' AND "amount_fils" < 0 AND "description" IS NOT NULL AND "evidence_object_key" IS NOT NULL AND "recorded_by" IS NOT NULL))));
ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_evidence_check" CHECK (num_nulls("evidence_object_key", "evidence_sha256") IN (0, 2) AND ("evidence_sha256" IS NULL OR octet_length("evidence_sha256") = 32) AND ("evidence_object_key" IS NULL OR char_length("evidence_object_key") BETWEEN 1 AND 512) AND ("description" IS NULL OR char_length("description") BETWEEN 1 AND 500));
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_amount_check" CHECK ("cost_fils" > 0 AND "currency" = 'KWD');

CREATE FUNCTION "financial_postings_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_orig app.financial_postings%ROWTYPE;
BEGIN
  IF pg_trigger_depth() < 2 THEN
    PERFORM app.refund_staff_check(NEW.recorded_by, ARRAY['FINANCE']);
    IF NEW.reversal_of IS NULL THEN
      IF NEW.kind <> 'STORE_EXPENSE' THEN
        RAISE EXCEPTION 'only store expenses are posted manually' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT * INTO v_orig FROM app.financial_postings WHERE id = NEW.reversal_of;
      IF v_orig.id IS NULL OR v_orig.reversal_of IS NOT NULL THEN
        RAISE EXCEPTION 'only an original posting can be reversed' USING ERRCODE = 'check_violation';
      END IF;
      NEW.kind := v_orig.kind;
      NEW.amount_fils := -v_orig.amount_fils;
      NEW.order_id := v_orig.order_id;
      NEW.verification_id := v_orig.verification_id;
      NEW.refund_request_id := v_orig.refund_request_id;
    END IF;
  END IF;
  NEW.currency := 'KWD';
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "financial_postings_before_insert" BEFORE INSERT ON "financial_postings" FOR EACH ROW EXECUTE FUNCTION "financial_postings_before_insert"();

CREATE FUNCTION "financial_postings_immutable"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'financial postings are immutable; post a reversal' USING ERRCODE = 'check_violation';
END
$$;
CREATE TRIGGER "financial_postings_immutable" BEFORE UPDATE ON "financial_postings" FOR EACH ROW EXECUTE FUNCTION "financial_postings_immutable"();

CREATE FUNCTION "wallet_credit_verifications_post"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  INSERT INTO app.financial_postings (posting_key, kind, amount_fils, order_id, verification_id, recorded_by)
  VALUES ('receipt:' || NEW.id, 'CUSTOMER_RECEIPT', NEW.amount_fils, NEW.order_id, NEW.id, NEW.verified_by);
  RETURN NULL;
END
$$;
CREATE TRIGGER "wallet_credit_verifications_post" AFTER INSERT ON "wallet_credit_verifications" FOR EACH ROW EXECUTE FUNCTION "wallet_credit_verifications_post"();

CREATE FUNCTION "refund_executions_post"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_order uuid;
  v_amount bigint;
BEGIN
  IF NEW.outcome = 'VERIFIED_COMPLETE' THEN
    SELECT order_id, amount_fils INTO v_order, v_amount FROM app.refund_requests WHERE id = NEW.request_id;
    INSERT INTO app.financial_postings (posting_key, kind, amount_fils, order_id, refund_request_id, recorded_by)
    VALUES ('refund:' || NEW.request_id, 'CUSTOMER_REFUND', -v_amount, v_order, NEW.request_id, NEW.executed_by);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "refund_executions_post" AFTER INSERT ON "refund_executions" FOR EACH ROW EXECUTE FUNCTION "refund_executions_post"();

GRANT INSERT ON "financial_postings", "product_costs" TO store_app;
