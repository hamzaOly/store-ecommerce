CREATE FUNCTION "refund_executions_destination"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.wallet_code IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM app.refund_requests r JOIN app.wallet_credit_verifications c ON c.order_id = r.order_id
        WHERE r.id = NEW.request_id AND c.wallet_code = NEW.wallet_code)
     AND NOT EXISTS (
       SELECT 1 FROM app.refund_approvals a WHERE a.request_id = NEW.request_id AND a.kind = 'OWNER') THEN
    RAISE EXCEPTION 'refund destination is not a paying wallet' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "refund_executions_destination" BEFORE INSERT ON "refund_executions" FOR EACH ROW EXECUTE FUNCTION "refund_executions_destination"();
