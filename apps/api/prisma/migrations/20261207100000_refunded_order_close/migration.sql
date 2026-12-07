CREATE TABLE "late_payment_returns" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "amount_fils" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "late_payment_returns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "late_payment_returns_order_id_idx" ON "late_payment_returns"("order_id");

CREATE UNIQUE INDEX "late_payment_returns_verification_id_key" ON "late_payment_returns"("verification_id");

ALTER TABLE "late_payment_returns" ADD CONSTRAINT "late_payment_returns_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "late_payment_returns" ADD CONSTRAINT "late_payment_returns_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "wallet_credit_verifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "late_payment_returns" ADD CONSTRAINT "late_payment_returns_amount_check" CHECK ("amount_fils" > 0);

CREATE FUNCTION "late_payment_returns_immutable"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'late payment returns are immutable' USING ERRCODE = 'check_violation';
END
$$;
CREATE TRIGGER "late_payment_returns_immutable" BEFORE UPDATE OR DELETE ON "late_payment_returns" FOR EACH ROW EXECUTE FUNCTION "late_payment_returns_immutable"();

CREATE FUNCTION "order_closed_by_refund"(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.order_status_events
     WHERE order_id = p_order AND domain = 'ORDER' AND from_status = 'CANCELLED' AND to_status = 'CLOSED')
$$;
GRANT EXECUTE ON FUNCTION "order_closed_by_refund"(uuid) TO store_app;

CREATE OR REPLACE FUNCTION "orders_status_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.status <> 'OPEN'
     AND NOT (OLD.status = 'CANCELLED' AND NEW.status = 'CLOSED' AND NEW.payment_status = 'REFUNDED' AND pg_trigger_depth() >= 2) THEN
    RAISE EXCEPTION 'order status % is final', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "wallet_credit_verifications_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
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
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.verified_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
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

CREATE OR REPLACE FUNCTION "wallet_credit_verifications_apply"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_total bigint;
  v_received bigint;
  v_next app.payment_status;
BEGIN
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id;
  IF v_status IN ('CANCELLED', 'CLOSED') THEN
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

CREATE OR REPLACE FUNCTION "wallet_credit_verifications_record"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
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
  IF v_status = 'CLOSED' THEN
    INSERT INTO app.late_payment_returns (order_id, verification_id, amount_fils) VALUES (NEW.order_id, NEW.id, NEW.amount_fils);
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

CREATE OR REPLACE FUNCTION "refund_executions_apply"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_order uuid;
  v_status text;
  v_required bigint;
  v_credited bigint;
  v_refunded bigint;
  v_next app.payment_status;
BEGIN
  IF NEW.outcome <> 'VERIFIED_COMPLETE' THEN
    RETURN NULL;
  END IF;
  SELECT order_id INTO v_order FROM app.refund_requests WHERE id = NEW.request_id;
  SELECT status::text INTO v_status FROM app.orders WHERE id = v_order FOR UPDATE;
  SELECT products_total_fils INTO v_required FROM app.order_versions WHERE order_id = v_order ORDER BY version_number DESC LIMIT 1;
  SELECT coalesce(sum(amount_fils), 0) INTO v_credited FROM app.wallet_credit_verifications WHERE order_id = v_order;
  SELECT coalesce(sum(amount_fils), 0) INTO v_refunded FROM app.refund_requests WHERE order_id = v_order AND status = 'VERIFIED_COMPLETE';
  v_next := CASE
    WHEN v_refunded >= v_credited THEN 'REFUNDED'
    WHEN v_status IN ('CANCELLED', 'CLOSED') THEN 'PARTIAL_REFUND'
    WHEN v_credited - v_refunded = v_required THEN 'PAID_VERIFIED'
    WHEN v_credited - v_refunded > v_required THEN 'OVERPAID'
    ELSE 'PARTIAL_REFUND'
  END;
  UPDATE app.orders SET payment_status = v_next, updated_at = now() WHERE id = v_order AND payment_status IS DISTINCT FROM v_next;
  IF v_next = 'REFUNDED' AND v_status = 'CANCELLED' THEN
    UPDATE app.orders SET status = 'CLOSED', updated_at = now() WHERE id = v_order;
  END IF;
  RETURN NULL;
END
$$;
