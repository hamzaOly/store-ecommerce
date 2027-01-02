CREATE TYPE "online_payment_status" AS ENUM ('CREATED', 'CAPTURING', 'PENDING', 'COMPLETED', 'FAILED', 'EXPIRED', 'REVIEW');

CREATE TABLE "online_payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "status" "online_payment_status" NOT NULL DEFAULT 'CREATED',
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "provider_order_id" TEXT,
    "approve_url" TEXT,
    "capture_id" TEXT,
    "captured_at" TIMESTAMPTZ(3),
    "failure_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "online_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "online_payments_status_updated_at_idx" ON "online_payments"("status", "updated_at");
CREATE UNIQUE INDEX "online_payments_provider_provider_order_id_key" ON "online_payments"("provider", "provider_order_id");
CREATE UNIQUE INDEX "online_payments_provider_capture_id_key" ON "online_payments"("provider", "capture_id");
CREATE UNIQUE INDEX "online_payments_live_key" ON "online_payments"("order_id") WHERE "status" NOT IN ('FAILED', 'EXPIRED');

ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_values_check" CHECK ("provider" = 'PAYPAL' AND "amount_minor" > 0 AND "currency" = 'USD' AND char_length("provider_order_id") BETWEEN 1 AND 64 AND char_length("capture_id") BETWEEN 1 AND 64 AND char_length("approve_url") BETWEEN 1 AND 2000 AND char_length("failure_reason") BETWEEN 1 AND 100);
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_completed_check" CHECK ("status" <> 'COMPLETED' OR ("provider_order_id" IS NOT NULL AND "capture_id" IS NOT NULL AND "captured_at" IS NOT NULL));

CREATE FUNCTION "online_payments_before_update"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.order_id <> OLD.order_id OR NEW.provider <> OLD.provider OR NEW.amount_minor <> OLD.amount_minor
     OR NEW.currency <> OLD.currency OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (OLD.provider_order_id IS NOT NULL AND NEW.provider_order_id IS DISTINCT FROM OLD.provider_order_id)
     OR (OLD.capture_id IS NOT NULL AND NEW.capture_id IS DISTINCT FROM OLD.capture_id) THEN
    RAISE EXCEPTION 'online payment identity cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('COMPLETED', 'FAILED', 'EXPIRED', 'REVIEW') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'online payment is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "online_payments_before_update" BEFORE UPDATE ON "online_payments" FOR EACH ROW EXECUTE FUNCTION "online_payments_before_update"();

GRANT INSERT ON "online_payments" TO store_app;
GRANT UPDATE ("status", "provider_order_id", "approve_url", "capture_id", "captured_at", "failure_reason", "updated_at") ON "online_payments" TO store_app;

INSERT INTO "wallet_methods" ("code", "version", "name_ar", "name_en", "active", "payee_ciphertext", "payee_key_version", "active_from", "created_by")
VALUES ('paypal', 1, 'باي بال', 'PayPal', true, decode(repeat('00', 32), 'hex'), 1, now(), '00000000-0000-4000-8000-000000000001');

CREATE OR REPLACE FUNCTION app.wallet_credit_verifications_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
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
  IF v_status IS NULL OR (v_status = 'CLOSED' AND NOT app.order_closed_by_refund(NEW.order_id)) THEN
    RAISE EXCEPTION 'order does not accept credits' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.wallet_code = 'paypal' THEN
    IF NEW.verified_by <> '00000000-0000-4000-8000-000000000001' OR NOT EXISTS (
      SELECT 1 FROM app.online_payments p
      WHERE p.order_id = NEW.order_id AND p.provider = 'PAYPAL' AND p.status = 'COMPLETED'
        AND p.capture_id = NEW.transaction_reference AND p.amount_minor = NEW.amount_fils
        AND p.currency = (SELECT v.currency FROM app.order_versions v WHERE v.order_id = NEW.order_id ORDER BY v.version_number DESC LIMIT 1)
    ) THEN
      RAISE EXCEPTION 'online credit lacks a completed capture' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
      WHERE ur.user_id = NEW.verified_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
    ) THEN
      RAISE EXCEPTION 'verifier lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
    END IF;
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
$function$;

CREATE OR REPLACE FUNCTION app.orders_cancel_authority()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF v_actor = '00000000-0000-4000-8000-000000000001' AND EXISTS (SELECT 1 FROM app.online_payments p WHERE p.order_id = NEW.id AND p.status = 'COMPLETED') THEN
    RETURN NEW;
  END IF;
  IF session_user <> 'store_migrator' AND pg_trigger_depth() < 2 THEN
    IF v_actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM app.user_roles ur
        JOIN app.roles r ON r.id = ur.role_id
        JOIN app.users u ON u.id = ur.user_id
       WHERE ur.user_id = v_actor AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
    ) THEN
      RAISE EXCEPTION 'cancelling an order needs an active finance role' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
