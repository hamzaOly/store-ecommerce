CREATE OR REPLACE FUNCTION "grant_authority_check"(p_actor uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'grant actor must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = p_actor AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'STORE_OWNER'
  ) THEN
    RAISE EXCEPTION 'grant actor lacks an active store owner role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION "refund_staff_check"(p_user uuid, p_families text[]) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_user IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'refund operator must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = p_user AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family::text = ANY(p_families)
  ) THEN
    RAISE EXCEPTION 'refund operator lacks a required role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION "supplier_staff_check"(p_user uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_user IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'supplier operator must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = p_user AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'SALES'
  ) THEN
    RAISE EXCEPTION 'supplier operator lacks an active sales role' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION "transfer_claims_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.recorded_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'recorder must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.recorded_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'recorder lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.recorded_at := now();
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
  IF v_status IS NULL OR v_status = 'CLOSED' THEN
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

CREATE OR REPLACE FUNCTION "message_receipt_confirmations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.confirmed_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'confirmer must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'order is not open' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.confirmed_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'confirmer lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.confirmed_at := now();
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "underpayment_notices_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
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
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.notified_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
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

CREATE OR REPLACE FUNCTION "sales_link_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.opened_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'opener must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.opened_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'FINANCE'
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

CREATE OR REPLACE FUNCTION "supplier_availability_checks_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.checked_by IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'checker must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id JOIN app.users u ON u.id = ur.user_id
    WHERE ur.user_id = NEW.checked_by AND ur.revoked_at IS NULL AND u.status = 'ACTIVE' AND r.family = 'SALES'
  ) THEN
    RAISE EXCEPTION 'checker lacks an active sales role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status::text INTO v_status FROM app.orders WHERE id = NEW.order_id;
  IF v_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'order is not open' USING ERRCODE = 'check_violation';
  END IF;
  NEW.checked_at := now();
  RETURN NEW;
END
$$;
