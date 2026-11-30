CREATE TABLE "payment_policies" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "version" INTEGER NOT NULL,
    "settlement_window_minutes" INTEGER NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transfer_claims" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "wallet_method_id" UUID NOT NULL,
    "claimed_amount_fils" BIGINT,
    "customer_reference" TEXT,
    "receipt_object_key" TEXT,
    "receipt_sha256" BYTEA,
    "receipt_media_type" TEXT,
    "receipt_size_bytes" INTEGER,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_claims_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "wallet_credit_verifications" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "wallet_method_id" UUID NOT NULL,
    "wallet_code" TEXT NOT NULL,
    "transaction_reference" TEXT NOT NULL,
    "amount_fils" BIGINT NOT NULL,
    "credited_at" TIMESTAMPTZ(3) NOT NULL,
    "evidence_object_key" TEXT NOT NULL,
    "evidence_sha256" BYTEA NOT NULL,
    "evidence_media_type" TEXT NOT NULL,
    "evidence_size_bytes" INTEGER NOT NULL,
    "claim_id" UUID,
    "verified_by" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_credit_verifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_policies_version_key" ON "payment_policies"("version");

CREATE INDEX "transfer_claims_order_id_recorded_at_idx" ON "transfer_claims"("order_id", "recorded_at");

CREATE UNIQUE INDEX "transfer_claims_id_order_id_key" ON "transfer_claims"("id", "order_id");

CREATE INDEX "wallet_credit_verifications_order_id_verified_at_idx" ON "wallet_credit_verifications"("order_id", "verified_at");

CREATE UNIQUE INDEX "wallet_methods_id_code_key" ON "wallet_methods"("id", "code");

ALTER TABLE "payment_policies" ADD CONSTRAINT "payment_policies_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_wallet_method_id_fkey" FOREIGN KEY ("wallet_method_id") REFERENCES "wallet_methods"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_wallet_method_id_wallet_code_fkey" FOREIGN KEY ("wallet_method_id", "wallet_code") REFERENCES "wallet_methods"("id", "code") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_claim_id_order_id_fkey" FOREIGN KEY ("claim_id", "order_id") REFERENCES "transfer_claims"("id", "order_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "wallet_credit_verifications_reference_key" ON "wallet_credit_verifications"("wallet_code", lower("transaction_reference"));

ALTER TABLE "payment_policies" ADD CONSTRAINT "payment_policies_values_check" CHECK ("version" > 0 AND "settlement_window_minutes" > 0);
ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_amount_check" CHECK ("claimed_amount_fils" IS NULL OR "claimed_amount_fils" > 0);
ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_reference_check" CHECK ("customer_reference" IS NULL OR (char_length("customer_reference") BETWEEN 1 AND 128 AND "customer_reference" = btrim("customer_reference")));
ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_receipt_check" CHECK (num_nulls("receipt_object_key", "receipt_sha256", "receipt_media_type", "receipt_size_bytes") IN (0, 4) AND ("receipt_sha256" IS NULL OR octet_length("receipt_sha256") = 32) AND ("receipt_size_bytes" IS NULL OR "receipt_size_bytes" > 0) AND ("receipt_object_key" IS NULL OR char_length("receipt_object_key") BETWEEN 1 AND 512) AND ("receipt_media_type" IS NULL OR char_length("receipt_media_type") BETWEEN 1 AND 100));
ALTER TABLE "transfer_claims" ADD CONSTRAINT "transfer_claims_evidence_check" CHECK ("customer_reference" IS NOT NULL OR "receipt_object_key" IS NOT NULL);
ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_amount_check" CHECK ("amount_fils" > 0);
ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_reference_check" CHECK (char_length("transaction_reference") BETWEEN 1 AND 128 AND "transaction_reference" = btrim("transaction_reference"));
ALTER TABLE "wallet_credit_verifications" ADD CONSTRAINT "wallet_credit_verifications_evidence_check" CHECK (octet_length("evidence_sha256") = 32 AND "evidence_size_bytes" > 0 AND char_length("evidence_object_key") BETWEEN 1 AND 512 AND char_length("evidence_media_type") BETWEEN 1 AND 100);

CREATE FUNCTION "transfer_claims_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.recorded_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'recorder must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.recorded_by AND ur.revoked_at IS NULL AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'recorder lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.recorded_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "transfer_claims_before_insert" BEFORE INSERT ON "transfer_claims" FOR EACH ROW EXECUTE FUNCTION "transfer_claims_before_insert"();

CREATE FUNCTION "wallet_credit_verifications_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_active boolean;
  v_latest integer;
  v_version integer;
BEGIN
  IF NEW.verified_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'verifier must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_status IS NULL OR v_status = 'CLOSED' THEN
    RAISE EXCEPTION 'order does not accept credits' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.verified_by AND ur.revoked_at IS NULL AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'verifier lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT active, version INTO v_active, v_version FROM app.wallet_methods WHERE id = NEW.wallet_method_id;
  SELECT max(version) INTO v_latest FROM app.wallet_methods WHERE code = NEW.wallet_code;
  IF v_active IS NOT TRUE OR v_version IS DISTINCT FROM v_latest THEN
    RAISE EXCEPTION 'wallet method is not the active latest version' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.credited_at > now()::timestamptz(3) THEN
    RAISE EXCEPTION 'credit time is in the future' USING ERRCODE = 'check_violation';
  END IF;
  NEW.verified_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "wallet_credit_verifications_before_insert" BEFORE INSERT ON "wallet_credit_verifications" FOR EACH ROW EXECUTE FUNCTION "wallet_credit_verifications_before_insert"();

CREATE FUNCTION "wallet_credit_verifications_apply"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_total bigint;
  v_received bigint;
  v_next app.payment_status;
BEGIN
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id;
  IF v_status = 'CANCELLED' THEN
    v_next := 'REFUND_DUE';
  ELSE
    SELECT products_total_fils INTO v_total FROM app.order_versions WHERE order_id = NEW.order_id ORDER BY version_number DESC LIMIT 1;
    IF v_total IS NULL THEN
      RAISE EXCEPTION 'order has no version' USING ERRCODE = 'check_violation';
    END IF;
    SELECT sum(amount_fils) INTO v_received FROM app.wallet_credit_verifications WHERE order_id = NEW.order_id;
    v_next := CASE WHEN v_received < v_total THEN 'UNDERPAID' WHEN v_received = v_total THEN 'PAID_VERIFIED' ELSE 'OVERPAID' END;
  END IF;
  UPDATE app.orders SET payment_status = v_next, updated_at = now() WHERE id = NEW.order_id AND payment_status IS DISTINCT FROM v_next;
  RETURN NULL;
END
$$;
CREATE TRIGGER "wallet_credit_verifications_apply" AFTER INSERT ON "wallet_credit_verifications" FOR EACH ROW EXECUTE FUNCTION "wallet_credit_verifications_apply"();

CREATE FUNCTION "orders_payment_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status AND pg_trigger_depth() < 2 THEN
    IF NEW.payment_status NOT IN ('AWAITING_TRANSFER', 'CUSTOMER_CLAIMED_TRANSFER', 'FINANCE_REVIEW', 'PAYMENT_EXCEPTION') THEN
      RAISE EXCEPTION 'payment status is derived from wallet credit verifications' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM app.wallet_credit_verifications WHERE order_id = NEW.id) THEN
      RAISE EXCEPTION 'payment status is fixed once a credit is verified' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_payment_guard" BEFORE UPDATE OF "payment_status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_payment_guard"();

GRANT INSERT ON "payment_policies", "transfer_claims", "wallet_credit_verifications" TO store_app;
