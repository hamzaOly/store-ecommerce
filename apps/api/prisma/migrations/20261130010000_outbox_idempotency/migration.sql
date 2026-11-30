CREATE TYPE "outbox_status" AS ENUM ('PENDING', 'LEASED', 'DELIVERED', 'FAILED');

CREATE TYPE "idempotency_status" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED');

CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "business_key" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "outbox_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_owner" TEXT,
    "leased_until" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" BYTEA NOT NULL,
    "status" "idempotency_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "resource_type" TEXT,
    "resource_id" UUID,
    "response_code" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "outbox_events_business_key_key" ON "outbox_events"("business_key");

CREATE INDEX "outbox_events_status_available_at_idx" ON "outbox_events"("status", "available_at");

CREATE INDEX "outbox_events_aggregate_type_aggregate_id_idx" ON "outbox_events"("aggregate_type", "aggregate_id");

CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

CREATE UNIQUE INDEX "idempotency_records_scope_key_key" ON "idempotency_records"("scope", "key");

ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_values_check" CHECK (char_length("business_key") BETWEEN 1 AND 200 AND "business_key" = btrim("business_key") AND char_length("topic") <= 100 AND "topic" ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' AND "aggregate_type" ~ '^[a-z][a-z_]{0,63}$' AND "attempts" >= 0 AND ("last_error" IS NULL OR char_length("last_error") <= 500));
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_payload_check" CHECK (jsonb_typeof("payload") = 'object' AND octet_length("payload"::text) <= 2048 AND NOT ("payload" ?| ARRAY['password', 'token', 'otp', 'secret', 'phone', 'address', 'card']));
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_state_check" CHECK (("status" <> 'LEASED' OR ("lease_owner" IS NOT NULL AND "leased_until" IS NOT NULL)) AND (("status" = 'DELIVERED') = ("delivered_at" IS NOT NULL)));
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_values_check" CHECK ("scope" ~ '^[A-Za-z0-9_:.-]{1,200}$' AND char_length("key") BETWEEN 1 AND 200 AND "key" = btrim("key") AND octet_length("request_hash") = 32 AND "expires_at" > "created_at" AND ("response_code" IS NULL OR "response_code" BETWEEN 100 AND 599) AND (("resource_type" IS NULL) = ("resource_id" IS NULL)) AND ("resource_type" IS NULL OR "resource_type" ~ '^[a-z][a-z_]{0,63}$'));
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_state_check" CHECK (("status" = 'IN_PROGRESS') = ("completed_at" IS NULL) AND ("status" <> 'COMPLETED' OR "resource_id" IS NOT NULL OR "response_code" IS NOT NULL));

CREATE FUNCTION "outbox_events_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF (NEW.business_key, NEW.topic, NEW.aggregate_type, NEW.aggregate_id, NEW.payload, NEW.created_at)
     IS DISTINCT FROM (OLD.business_key, OLD.topic, OLD.aggregate_type, OLD.aggregate_id, OLD.payload, OLD.created_at)
     OR NEW.attempts < OLD.attempts THEN
    RAISE EXCEPTION 'outbox event identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING' AND NEW.status = 'LEASED')
    OR (OLD.status = 'LEASED' AND NEW.status IN ('DELIVERED', 'FAILED'))
    OR (OLD.status = 'LEASED' AND NEW.status = 'PENDING' AND NEW.attempts = OLD.attempts + 1)
    OR (OLD.status = 'FAILED' AND NEW.status = 'PENDING')
  ) THEN
    RAISE EXCEPTION 'invalid outbox transition' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'DELIVERED' THEN
    RAISE EXCEPTION 'delivered outbox events are final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "outbox_events_guard" BEFORE UPDATE ON "outbox_events" FOR EACH ROW EXECUTE FUNCTION "outbox_events_guard"();

CREATE FUNCTION "outbox_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.status := 'PENDING';
  NEW.attempts := 0;
  NEW.lease_owner := NULL;
  NEW.leased_until := NULL;
  NEW.delivered_at := NULL;
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "outbox_events_before_insert" BEFORE INSERT ON "outbox_events" FOR EACH ROW EXECUTE FUNCTION "outbox_events_before_insert"();

CREATE FUNCTION "orders_outbox"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  INSERT INTO app.outbox_events (business_key, topic, aggregate_type, aggregate_id, payload)
  VALUES ('finance.order_created:' || NEW.id, 'finance.order_created', 'order', NEW.id, jsonb_build_object('order_id', NEW.id, 'reference', NEW.reference));
  RETURN NULL;
END
$$;
CREATE TRIGGER "orders_outbox" AFTER INSERT ON "orders" FOR EACH ROW EXECUTE FUNCTION "orders_outbox"();

CREATE FUNCTION "sales_handoffs_outbox"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_reference text;
BEGIN
  SELECT reference INTO v_reference FROM app.orders WHERE id = NEW.order_id;
  INSERT INTO app.outbox_events (business_key, topic, aggregate_type, aggregate_id, payload)
  VALUES ('sales.order_paid:' || NEW.order_id, 'sales.order_paid', 'order', NEW.order_id, jsonb_build_object('order_id', NEW.order_id, 'reference', v_reference));
  RETURN NULL;
END
$$;
CREATE TRIGGER "sales_handoffs_outbox" AFTER INSERT ON "sales_handoffs" FOR EACH ROW EXECUTE FUNCTION "sales_handoffs_outbox"();

CREATE FUNCTION "idempotency_records_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.status := 'IN_PROGRESS';
  NEW.completed_at := NULL;
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "idempotency_records_before_insert" BEFORE INSERT ON "idempotency_records" FOR EACH ROW EXECUTE FUNCTION "idempotency_records_before_insert"();

CREATE FUNCTION "idempotency_records_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF (NEW.scope, NEW.key, NEW.request_hash, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM (OLD.scope, OLD.key, OLD.request_hash, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'idempotency identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'IN_PROGRESS' OR NEW.status NOT IN ('COMPLETED', 'FAILED') THEN
    RAISE EXCEPTION 'invalid idempotency transition' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "idempotency_records_guard" BEFORE UPDATE ON "idempotency_records" FOR EACH ROW EXECUTE FUNCTION "idempotency_records_guard"();

GRANT INSERT ON "outbox_events", "idempotency_records" TO store_app;
GRANT UPDATE ("status", "attempts", "available_at", "lease_owner", "leased_until", "delivered_at", "last_error") ON "outbox_events" TO store_app;
GRANT UPDATE ("status", "resource_type", "resource_id", "response_code", "completed_at") ON "idempotency_records" TO store_app;
