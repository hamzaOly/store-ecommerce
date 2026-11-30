CREATE OR REPLACE FUNCTION "refund_approvals_before_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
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
    IF NEW.approved_by = v_requester THEN
      RAISE EXCEPTION 'requester cannot approve own refund' USING ERRCODE = 'check_violation';
    END IF;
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
