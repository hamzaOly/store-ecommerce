CREATE TABLE "wallet_methods" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,
    "payee_ciphertext" BYTEA NOT NULL,
    "payee_key_version" SMALLINT NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_methods_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "contact_channel_policies" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "version" INTEGER NOT NULL,
    "finance_whatsapp_e164" TEXT NOT NULL,
    "sales_whatsapp_e164" TEXT NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_channel_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_link_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_link_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "message_receipt_confirmations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "sender_phone_matched" BOOLEAN NOT NULL,
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_receipt_confirmations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "wallet_methods_code_version_key" ON "wallet_methods"("code", "version");

CREATE UNIQUE INDEX "contact_channel_policies_version_key" ON "contact_channel_policies"("version");

CREATE INDEX "chat_link_events_order_id_opened_at_idx" ON "chat_link_events"("order_id", "opened_at");

CREATE INDEX "message_receipt_confirmations_order_id_confirmed_at_idx" ON "message_receipt_confirmations"("order_id", "confirmed_at");

ALTER TABLE "wallet_methods" ADD CONSTRAINT "wallet_methods_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "contact_channel_policies" ADD CONSTRAINT "contact_channel_policies_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "chat_link_events" ADD CONSTRAINT "chat_link_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "message_receipt_confirmations" ADD CONSTRAINT "message_receipt_confirmations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "message_receipt_confirmations" ADD CONSTRAINT "message_receipt_confirmations_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "message_receipt_confirmations_matched_key" ON "message_receipt_confirmations"("order_id") WHERE "sender_phone_matched";

ALTER TABLE "wallet_methods" ADD CONSTRAINT "wallet_methods_values_check" CHECK ("version" > 0 AND char_length("code") BETWEEN 1 AND 64 AND char_length("name_ar") BETWEEN 1 AND 200 AND char_length("name_en") BETWEEN 1 AND 200);
ALTER TABLE "wallet_methods" ADD CONSTRAINT "wallet_methods_payee_check" CHECK (octet_length("payee_ciphertext") > 28 AND "payee_key_version" > 0);
ALTER TABLE "contact_channel_policies" ADD CONSTRAINT "contact_channel_policies_version_check" CHECK ("version" > 0);
ALTER TABLE "contact_channel_policies" ADD CONSTRAINT "contact_channel_policies_e164_check" CHECK ("finance_whatsapp_e164" ~ '^\+[1-9][0-9]{7,14}$' AND "sales_whatsapp_e164" ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "contact_channel_policies" ADD CONSTRAINT "contact_channel_policies_distinct_check" CHECK ("finance_whatsapp_e164" <> "sales_whatsapp_e164");

CREATE FUNCTION "message_receipt_confirmations_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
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
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
    WHERE ur.user_id = NEW.confirmed_by AND ur.revoked_at IS NULL AND r.family = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'confirmer lacks an active finance role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.confirmed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "message_receipt_confirmations_before_insert" BEFORE INSERT ON "message_receipt_confirmations" FOR EACH ROW EXECUTE FUNCTION "message_receipt_confirmations_before_insert"();

CREATE FUNCTION "message_receipt_confirmations_apply"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.sender_phone_matched THEN
    UPDATE app.orders SET communication_status = 'MESSAGE_MANUALLY_CONFIRMED', updated_at = now() WHERE id = NEW.order_id;
  ELSE
    UPDATE app.orders SET communication_status = 'CONTACT_EXCEPTION', updated_at = now()
    WHERE id = NEW.order_id AND NOT EXISTS (
      SELECT 1 FROM app.message_receipt_confirmations c WHERE c.order_id = NEW.order_id AND c.sender_phone_matched
    );
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "message_receipt_confirmations_apply" AFTER INSERT ON "message_receipt_confirmations" FOR EACH ROW EXECUTE FUNCTION "message_receipt_confirmations_apply"();

CREATE FUNCTION "orders_communication_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.communication_status = 'MESSAGE_MANUALLY_CONFIRMED' AND OLD.communication_status IS DISTINCT FROM NEW.communication_status AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'message confirmation is recorded through message_receipt_confirmations' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "orders_communication_guard" BEFORE UPDATE OF "communication_status" ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_communication_guard"();

GRANT INSERT ON "wallet_methods", "contact_channel_policies", "chat_link_events", "message_receipt_confirmations" TO store_app;
