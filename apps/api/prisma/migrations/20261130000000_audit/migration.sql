CREATE TYPE "actor_kind" AS ENUM ('USER', 'SERVICE');

CREATE TYPE "audit_result" AS ENUM ('SUCCEEDED', 'DENIED', 'FAILED');

CREATE TYPE "security_severity" AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "actor_kind" "actor_kind" NOT NULL,
    "actor_id" UUID,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "result" "audit_result" NOT NULL,
    "correlation_id" UUID NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "security_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "event_type" TEXT NOT NULL,
    "severity" "security_severity" NOT NULL,
    "subject_user_id" UUID,
    "network_fingerprint" BYTEA,
    "correlation_id" UUID NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_logs_entity_type_entity_id_occurred_at_idx" ON "audit_logs"("entity_type", "entity_id", "occurred_at");

CREATE INDEX "audit_logs_actor_id_occurred_at_idx" ON "audit_logs"("actor_id", "occurred_at");

CREATE INDEX "security_events_event_type_occurred_at_idx" ON "security_events"("event_type", "occurred_at");

CREATE INDEX "security_events_subject_user_id_occurred_at_idx" ON "security_events"("subject_user_id", "occurred_at");

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "security_events" ADD CONSTRAINT "security_events_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_values_check" CHECK ("entity_type" ~ '^[a-z][a-z_]{0,63}$' AND "action" ~ '^[a-z][a-z_.]{0,63}$' AND (("actor_kind" = 'USER') = ("actor_id" IS NOT NULL)));
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_details_check" CHECK (jsonb_typeof("details") = 'object' AND octet_length("details"::text) <= 4096 AND NOT ("details" ?| ARRAY['password', 'token', 'otp', 'secret', 'phone', 'address', 'card']));
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_values_check" CHECK ("event_type" ~ '^[a-z][a-z_.]{0,63}$' AND ("network_fingerprint" IS NULL OR octet_length("network_fingerprint") = 32));
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_details_check" CHECK (jsonb_typeof("details") = 'object' AND octet_length("details"::text) <= 4096 AND NOT ("details" ?| ARRAY['password', 'token', 'otp', 'secret', 'phone', 'address', 'card']));

CREATE FUNCTION "append_only_reject"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END
$$;
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "append_only_reject"();
CREATE TRIGGER "security_events_append_only" BEFORE UPDATE ON "security_events" FOR EACH ROW EXECUTE FUNCTION "append_only_reject"();

CREATE FUNCTION "audit_logs_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.actor_kind = 'USER' AND NEW.actor_id IS DISTINCT FROM nullif(current_setting('app.actor_id', true), '')::uuid THEN
    RAISE EXCEPTION 'audit actor must be app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  NEW.occurred_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "audit_logs_before_insert" BEFORE INSERT ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "audit_logs_before_insert"();

CREATE FUNCTION "security_events_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.occurred_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER "security_events_before_insert" BEFORE INSERT ON "security_events" FOR EACH ROW EXECUTE FUNCTION "security_events_before_insert"();

GRANT INSERT ON "audit_logs", "security_events" TO store_app;
