CREATE TYPE "payment_mismatch_kind" AS ENUM ('UNDERPAID', 'OVERPAID');

CREATE TABLE "payment_mismatches" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "kind" "payment_mismatch_kind" NOT NULL,
    "required_fils" BIGINT NOT NULL,
    "received_fils" BIGINT NOT NULL,
    "difference_fils" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_mismatches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "underpayment_notices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "notified_by" UUID NOT NULL,
    "notified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "underpayment_notices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_handoffs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "handed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_handoffs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_link_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "opened_by" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_link_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_mismatches_verification_id_key" ON "payment_mismatches"("verification_id");

CREATE INDEX "payment_mismatches_order_id_created_at_idx" ON "payment_mismatches"("order_id", "created_at");

CREATE UNIQUE INDEX "underpayment_notices_order_id_key" ON "underpayment_notices"("order_id");

CREATE INDEX "underpayment_notices_deadline_at_idx" ON "underpayment_notices"("deadline_at");

CREATE UNIQUE INDEX "sales_handoffs_order_id_key" ON "sales_handoffs"("order_id");

CREATE UNIQUE INDEX "sales_handoffs_verification_id_key" ON "sales_handoffs"("verification_id");

CREATE INDEX "sales_link_events_order_id_opened_at_idx" ON "sales_link_events"("order_id", "opened_at");

ALTER TABLE "payment_mismatches" ADD CONSTRAINT "payment_mismatches_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "payment_mismatches" ADD CONSTRAINT "payment_mismatches_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "wallet_credit_verifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "underpayment_notices" ADD CONSTRAINT "underpayment_notices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "underpayment_notices" ADD CONSTRAINT "underpayment_notices_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "payment_policies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "underpayment_notices" ADD CONSTRAINT "underpayment_notices_notified_by_fkey" FOREIGN KEY ("notified_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sales_handoffs" ADD CONSTRAINT "sales_handoffs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sales_handoffs" ADD CONSTRAINT "sales_handoffs_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "wallet_credit_verifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sales_link_events" ADD CONSTRAINT "sales_link_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sales_link_events" ADD CONSTRAINT "sales_link_events_opened_by_fkey" FOREIGN KEY ("opened_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "payment_mismatches" ADD CONSTRAINT "payment_mismatches_amounts_check" CHECK ("required_fils" >= 0 AND "received_fils" > 0 AND "difference_fils" = "received_fils" - "required_fils" AND (("kind" = 'UNDERPAID' AND "difference_fils" < 0) OR ("kind" = 'OVERPAID' AND "difference_fils" > 0)));
ALTER TABLE "underpayment_notices" ADD CONSTRAINT "underpayment_notices_deadline_check" CHECK ("deadline_at" > "notified_at");

CREATE FUNCTION "wallet_credit_verifications_record"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_payment text;
  v_total bigint;
  v_received bigint;
BEGIN
  SELECT status::text, payment_status::text INTO v_status, v_payment FROM app.orders WHERE id = NEW.order_id;
  IF v_status = 'CANCELLED' THEN
    RETURN NULL;
  END IF;
  IF v_payment IN ('UNDERPAID', 'OVERPAID') THEN
    SELECT products_total_fils INTO v_total FROM app.order_versions WHERE order_id = NEW.order_id ORDER BY version_number DESC LIMIT 1;
    SELECT sum(amount_fils) INTO v_received FROM app.wallet_credit_verifications WHERE order_id = NEW.order_id;
    INSERT INTO app.payment_mismatches (order_id, verification_id, kind, required_fils, received_fils, difference_fils)
    VALUES (NEW.order_id, NEW.id, v_payment::app.payment_mismatch_kind, v_total, v_received, v_received - v_total);
  END IF;
  IF v_payment IN ('PAID_VERIFIED', 'OVERPAID') THEN
    INSERT INTO app.sales_handoffs (order_id, verification_id) VALUES (NEW.order_id, NEW.id) ON CONFLICT (order_id) DO NOTHING;
    UPDATE app.orders SET fulfillment_status = 'SALES_REVIEW', updated_at = now() WHERE id = NEW.order_id AND fulfillment_status = 'WAITING_FINANCE';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "wallet_credit_verifications_record" AFTER INSERT ON "wallet_credit_verifications" FOR EACH ROW EXECUTE FUNCTION "wallet_credit_verifications_record"();

CREATE FUNCTION "orders_fulfillment_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status AND OLD.fulfillment_status = 'WAITING_FINANCE' AND pg_trigger_depth() < 2
     AND NOT EXISTS (SELECT 1 FROM app.sales_handoffs WHERE order_id = NEW.id) THEN
    RAISE EXCEPTION 'fulfillment starts only after a sales handoff' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_fulfillment_guard" BEFORE UPDATE OF "fulfillment_status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_fulfillment_guard"();

CREATE FUNCTION "underpayment_notices_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_payment text;
  v_policy uuid;
  v_window integer;
BEGIN
  IF NEW.notified_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'notifier must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.notified_by AND ur.revoked_at IS NULL AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'notifier lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status::text, payment_status::text INTO v_status, v_payment FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'OPEN' OR v_payment IS DISTINCT FROM 'UNDERPAID' THEN
    RAISE EXCEPTION 'order is not an open underpaid order' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, settlement_window_minutes INTO v_policy, v_window FROM app.payment_policies WHERE active_from <= now()::timestamptz(3) ORDER BY version DESC LIMIT 1;
  IF v_policy IS NULL THEN
    RAISE EXCEPTION 'no active payment policy' USING ERRCODE = 'check_violation';
  END IF;
  NEW.policy_id := v_policy;
  NEW.notified_at := now();
  NEW.deadline_at := now() + make_interval(mins => v_window);
  RETURN NEW;
END
$$;
CREATE TRIGGER "underpayment_notices_before_insert" BEFORE INSERT ON "underpayment_notices" FOR EACH ROW EXECUTE FUNCTION "underpayment_notices_before_insert"();

CREATE FUNCTION "sales_link_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.opened_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'opener must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.opened_by AND ur.revoked_at IS NULL AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'opener lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.sales_handoffs WHERE order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'order has no sales handoff' USING ERRCODE = 'check_violation';
  END IF;
  NEW.opened_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "sales_link_events_before_insert" BEFORE INSERT ON "sales_link_events" FOR EACH ROW EXECUTE FUNCTION "sales_link_events_before_insert"();

GRANT INSERT ON "underpayment_notices", "sales_link_events" TO store_app;
