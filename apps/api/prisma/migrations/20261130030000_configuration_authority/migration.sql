CREATE FUNCTION "configuration_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.created_by);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "contact_channel_policies_before_insert" BEFORE INSERT ON "contact_channel_policies" FOR EACH ROW EXECUTE FUNCTION "configuration_before_insert"();
CREATE TRIGGER "wallet_methods_before_insert" BEFORE INSERT ON "wallet_methods" FOR EACH ROW EXECUTE FUNCTION "configuration_before_insert"();
CREATE TRIGGER "refund_policies_before_insert" BEFORE INSERT ON "refund_policies" FOR EACH ROW EXECUTE FUNCTION "configuration_before_insert"();
CREATE TRIGGER "payment_policies_before_insert" BEFORE INSERT ON "payment_policies" FOR EACH ROW EXECUTE FUNCTION "configuration_before_insert"();
CREATE TRIGGER "order_policies_before_insert" BEFORE INSERT ON "order_policies" FOR EACH ROW EXECUTE FUNCTION "configuration_before_insert"();
