CREATE FUNCTION "orders_status_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.status <> 'OPEN' THEN
    RAISE EXCEPTION 'order status % is final', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_status_guard" BEFORE UPDATE OF "status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_status_guard"();
