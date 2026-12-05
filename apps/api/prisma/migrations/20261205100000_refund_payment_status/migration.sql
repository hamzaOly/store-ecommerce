CREATE FUNCTION "refund_executions_apply"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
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
    WHEN v_status = 'CANCELLED' THEN 'PARTIAL_REFUND'
    WHEN v_credited - v_refunded = v_required THEN 'PAID_VERIFIED'
    WHEN v_credited - v_refunded > v_required THEN 'OVERPAID'
    ELSE 'PARTIAL_REFUND'
  END;
  UPDATE app.orders SET payment_status = v_next, updated_at = now() WHERE id = v_order AND payment_status IS DISTINCT FROM v_next;
  RETURN NULL;
END
$$;
CREATE TRIGGER "refund_executions_apply" AFTER INSERT ON "refund_executions" FOR EACH ROW EXECUTE FUNCTION "refund_executions_apply"();
