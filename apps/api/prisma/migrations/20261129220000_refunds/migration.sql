CREATE TYPE "refund_reason" AS ENUM ('OVERPAYMENT', 'LATE_PAYMENT', 'CANCELLED_ORDER', 'SUPPLIER_SHORTAGE', 'FAILED_DELIVERY', 'PAYMENT_ERROR', 'LEGAL_REMEDY');

CREATE TYPE "refund_status" AS ENUM ('REQUESTED', 'APPROVED_FINANCE', 'OWNER_APPROVAL_REQUIRED', 'APPROVED_OWNER', 'TRANSFER_SENT', 'VERIFIED_COMPLETE', 'UNKNOWN', 'FAILED');

CREATE TYPE "refund_approval_kind" AS ENUM ('FINANCE', 'OWNER');

CREATE TYPE "refund_outcome" AS ENUM ('TRANSFER_SENT', 'VERIFIED_COMPLETE', 'UNKNOWN', 'FAILED');

CREATE TABLE "refund_policies" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "version" INTEGER NOT NULL,
    "owner_approval_threshold_fils" BIGINT NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refund_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "request_key" TEXT NOT NULL,
    "amount_fils" BIGINT NOT NULL,
    "reason" "refund_reason" NOT NULL,
    "status" "refund_status" NOT NULL DEFAULT 'REQUESTED',
    "owner_approval_required" BOOLEAN NOT NULL DEFAULT true,
    "policy_id" UUID,
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refund_approvals" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "request_id" UUID NOT NULL,
    "kind" "refund_approval_kind" NOT NULL,
    "approved_by" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refund_executions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "request_id" UUID NOT NULL,
    "outcome" "refund_outcome" NOT NULL,
    "wallet_method_id" UUID,
    "wallet_code" TEXT,
    "outbound_reference" TEXT,
    "evidence_object_key" TEXT,
    "evidence_sha256" BYTEA,
    "executed_by" UUID NOT NULL,
    "executed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_executions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "refund_policies_version_key" ON "refund_policies"("version");

CREATE INDEX "refund_requests_status_idx" ON "refund_requests"("status");

CREATE UNIQUE INDEX "refund_requests_order_id_request_key_key" ON "refund_requests"("order_id", "request_key");

CREATE UNIQUE INDEX "refund_approvals_request_id_kind_key" ON "refund_approvals"("request_id", "kind");

CREATE INDEX "refund_executions_request_id_executed_at_idx" ON "refund_executions"("request_id", "executed_at");

ALTER TABLE "refund_policies" ADD CONSTRAINT "refund_policies_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "refund_policies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_approvals" ADD CONSTRAINT "refund_approvals_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "refund_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_approvals" ADD CONSTRAINT "refund_approvals_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "refund_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_wallet_method_id_wallet_code_fkey" FOREIGN KEY ("wallet_method_id", "wallet_code") REFERENCES "wallet_methods"("id", "code") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_executed_by_fkey" FOREIGN KEY ("executed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "refund_executions_reference_key" ON "refund_executions"("wallet_code", lower("outbound_reference")) WHERE "outbound_reference" IS NOT NULL;

ALTER TABLE "refund_policies" ADD CONSTRAINT "refund_policies_values_check" CHECK ("version" > 0 AND "owner_approval_threshold_fils" > 0);
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_values_check" CHECK ("amount_fils" > 0 AND char_length("request_key") BETWEEN 1 AND 100 AND "request_key" = btrim("request_key"));
ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_wallet_check" CHECK (("wallet_method_id" IS NULL) = ("wallet_code" IS NULL) AND ("outbound_reference" IS NULL OR "wallet_method_id" IS NOT NULL));
ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_reference_check" CHECK ("outbound_reference" IS NULL OR (char_length("outbound_reference") BETWEEN 1 AND 128 AND "outbound_reference" = btrim("outbound_reference")));
ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_evidence_check" CHECK (num_nulls("evidence_object_key", "evidence_sha256") IN (0, 2) AND ("evidence_sha256" IS NULL OR octet_length("evidence_sha256") = 32) AND ("evidence_object_key" IS NULL OR char_length("evidence_object_key") BETWEEN 1 AND 512));
ALTER TABLE "refund_executions" ADD CONSTRAINT "refund_executions_outcome_check" CHECK (("outcome" <> 'FAILED' OR "outbound_reference" IS NULL) AND ("outcome" <> 'TRANSFER_SENT' OR "outbound_reference" IS NOT NULL) AND ("outcome" <> 'VERIFIED_COMPLETE' OR "evidence_object_key" IS NOT NULL));

CREATE FUNCTION "refund_staff_check"(p_user uuid, p_families text[]) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_user IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'refund operator must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user AND ur.revoked_at IS NULL AND r.family::text = ANY(p_families)
  ) THEN
    RAISE EXCEPTION 'refund operator lacks a required role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "refund_staff_check"(uuid, text[]) TO store_app;

CREATE FUNCTION "refund_requests_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_credited bigint;
  v_requested bigint;
  v_policy uuid;
  v_threshold bigint;
BEGIN
  PERFORM app.refund_staff_check(NEW.requested_by, CASE WHEN NEW.reason = 'SUPPLIER_SHORTAGE' THEN ARRAY['FINANCE', 'SALES'] ELSE ARRAY['FINANCE'] END);
  PERFORM 1 FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  SELECT coalesce(sum(amount_fils), 0) INTO v_credited FROM app.wallet_credit_verifications WHERE order_id = NEW.order_id;
  SELECT coalesce(sum(amount_fils), 0) INTO v_requested FROM app.refund_requests WHERE order_id = NEW.order_id AND status <> 'FAILED';
  IF v_requested + NEW.amount_fils > v_credited THEN
    RAISE EXCEPTION 'refund exceeds verified credits' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, owner_approval_threshold_fils INTO v_policy, v_threshold FROM app.refund_policies
   WHERE active_from <= now()::timestamptz(3) ORDER BY version DESC LIMIT 1;
  NEW.policy_id := v_policy;
  NEW.owner_approval_required := v_policy IS NULL OR v_requested + NEW.amount_fils > v_threshold;
  NEW.status := 'REQUESTED';
  NEW.requested_at := now();
  NEW.status_changed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "refund_requests_before_insert" BEFORE INSERT ON "refund_requests" FOR EACH ROW EXECUTE FUNCTION "refund_requests_before_insert"();

CREATE FUNCTION "refund_requests_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'refund requests change only through approvals and executions' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "refund_requests_guard" BEFORE UPDATE ON "refund_requests" FOR EACH ROW EXECUTE FUNCTION "refund_requests_guard"();

CREATE FUNCTION "refund_approvals_before_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_required boolean;
  v_requester uuid;
  v_next app.refund_status;
BEGIN
  SELECT status::text, owner_approval_required, requested_by INTO v_status, v_required, v_requester
    FROM app.refund_requests WHERE id = NEW.request_id FOR UPDATE;
  IF NEW.kind = 'FINANCE' THEN
    PERFORM app.refund_staff_check(NEW.approved_by, ARRAY['FINANCE']);
    IF NEW.approved_by = v_requester THEN
      RAISE EXCEPTION 'requester cannot approve own refund' USING ERRCODE = 'check_violation';
    END IF;
    IF v_status IS DISTINCT FROM 'REQUESTED' THEN
      RAISE EXCEPTION 'refund is not awaiting finance approval' USING ERRCODE = 'check_violation';
    END IF;
    v_next := CASE WHEN v_required THEN 'OWNER_APPROVAL_REQUIRED' ELSE 'APPROVED_FINANCE' END;
  ELSE
    PERFORM app.refund_staff_check(NEW.approved_by, ARRAY['STORE_OWNER']);
    IF v_status IS DISTINCT FROM 'OWNER_APPROVAL_REQUIRED' THEN
      RAISE EXCEPTION 'refund is not awaiting owner approval' USING ERRCODE = 'check_violation';
    END IF;
    v_next := 'APPROVED_OWNER';
  END IF;
  NEW.approved_at := now();
  UPDATE app.refund_requests SET status = v_next, status_changed_at = now() WHERE id = NEW.request_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER "refund_approvals_before_insert" BEFORE INSERT ON "refund_approvals" FOR EACH ROW EXECUTE FUNCTION "refund_approvals_before_insert"();

CREATE FUNCTION "refund_executions_before_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
  v_prior_reference boolean;
BEGIN
  PERFORM app.refund_staff_check(NEW.executed_by, ARRAY['FINANCE']);
  SELECT status::text INTO v_status FROM app.refund_requests WHERE id = NEW.request_id FOR UPDATE;
  IF NOT (
       (v_status IN ('APPROVED_FINANCE', 'APPROVED_OWNER') AND NEW.outcome IN ('TRANSFER_SENT', 'UNKNOWN', 'FAILED'))
    OR (v_status = 'TRANSFER_SENT' AND NEW.outcome IN ('VERIFIED_COMPLETE', 'UNKNOWN', 'FAILED'))
    OR (v_status = 'UNKNOWN' AND NEW.outcome IN ('VERIFIED_COMPLETE', 'FAILED'))
  ) THEN
    RAISE EXCEPTION 'invalid refund execution transition' USING ERRCODE = 'check_violation';
  END IF;
  SELECT EXISTS (SELECT 1 FROM app.refund_executions WHERE request_id = NEW.request_id AND outbound_reference IS NOT NULL) INTO v_prior_reference;
  IF v_prior_reference AND NEW.outbound_reference IS NOT NULL THEN
    RAISE EXCEPTION 'refund already has an outbound reference' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'VERIFIED_COMPLETE' AND NOT v_prior_reference AND NEW.outbound_reference IS NULL THEN
    RAISE EXCEPTION 'verified refund needs an outbound reference' USING ERRCODE = 'check_violation';
  END IF;
  NEW.executed_at := now();
  UPDATE app.refund_requests SET status = NEW.outcome::text::app.refund_status, status_changed_at = now() WHERE id = NEW.request_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER "refund_executions_before_insert" BEFORE INSERT ON "refund_executions" FOR EACH ROW EXECUTE FUNCTION "refund_executions_before_insert"();

GRANT INSERT ON "refund_policies", "refund_requests", "refund_approvals", "refund_executions" TO store_app;
