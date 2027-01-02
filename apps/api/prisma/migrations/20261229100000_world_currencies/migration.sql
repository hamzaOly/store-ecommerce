DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "variant_prices") OR EXISTS (SELECT 1 FROM "orders") OR EXISTS (SELECT 1 FROM "financial_postings") OR EXISTS (SELECT 1 FROM "product_costs") OR EXISTS (SELECT 1 FROM "supplier_offer_costs") THEN
    RAISE EXCEPTION 'the world edition needs its own empty database' USING ERRCODE = 'check_violation';
  END IF;
END
$$;

ALTER TABLE "variant_prices" ALTER COLUMN "currency" SET DEFAULT 'JOD';
ALTER TABLE "order_versions" ALTER COLUMN "currency" SET DEFAULT 'JOD';
ALTER TABLE "supplier_offer_costs" ALTER COLUMN "currency" SET DEFAULT 'JOD';
ALTER TABLE "supplier_purchase_order_items" ALTER COLUMN "currency" SET DEFAULT 'JOD';
ALTER TABLE "financial_postings" ALTER COLUMN "currency" SET DEFAULT 'JOD';
ALTER TABLE "product_costs" ALTER COLUMN "currency" SET DEFAULT 'JOD';

ALTER TABLE "variant_prices" DROP CONSTRAINT "variant_prices_currency_check";
ALTER TABLE "variant_prices" ADD CONSTRAINT "variant_prices_currency_check" CHECK ("currency" IN ('JOD', 'USD'));
ALTER TABLE "order_versions" DROP CONSTRAINT "order_versions_total_check";
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_total_check" CHECK ("products_total_fils" >= 0 AND "currency" IN ('JOD', 'USD'));
ALTER TABLE "supplier_offer_costs" DROP CONSTRAINT "supplier_offer_costs_amount_check";
ALTER TABLE "supplier_offer_costs" ADD CONSTRAINT "supplier_offer_costs_amount_check" CHECK ("cost_fils" > 0 AND "currency" = 'JOD');
ALTER TABLE "supplier_purchase_order_items" DROP CONSTRAINT "supplier_purchase_order_items_values_check";
ALTER TABLE "supplier_purchase_order_items" ADD CONSTRAINT "supplier_purchase_order_items_values_check" CHECK ("quantity" > 0 AND "unit_cost_fils" > 0 AND "currency" = 'JOD');
ALTER TABLE "financial_postings" DROP CONSTRAINT "financial_postings_values_check";
ALTER TABLE "financial_postings" ADD CONSTRAINT "financial_postings_values_check" CHECK ("amount_fils" <> 0 AND "currency" IN ('JOD', 'USD') AND char_length("posting_key") BETWEEN 1 AND 200 AND "posting_key" = btrim("posting_key"));
ALTER TABLE "product_costs" DROP CONSTRAINT "product_costs_amount_check";
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_amount_check" CHECK ("cost_fils" > 0 AND "currency" = 'JOD');

DROP INDEX "variant_prices_variant_id_valid_from_key";
CREATE UNIQUE INDEX "variant_prices_variant_id_currency_valid_from_key" ON "variant_prices"("variant_id", "currency", "valid_from");

ALTER TABLE "orders" DROP CONSTRAINT "orders_reference_format_check";
ALTER TABLE "orders" ADD CONSTRAINT "orders_reference_format_check" CHECK ("reference" ~ '^ST-[0-9A-HJKMNP-TV-Z-]+$' AND char_length("reference") BETWEEN 8 AND 20);

ALTER TABLE "order_versions" ADD COLUMN "destination_country" CHAR(2);
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_destination_check" CHECK (
  ("delivery_method" = 'DELIVERY' AND "destination_country" IS NOT NULL AND "destination_country" ~ '^[A-Z]{2}$')
  OR ("delivery_method" = 'PICKUP' AND "destination_country" IS NULL));

CREATE OR REPLACE FUNCTION app.variant_prices_ordered()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
BEGIN
  IF session_user <> 'store_migrator'
     AND EXISTS (SELECT 1 FROM "variant_prices" WHERE "variant_id" = NEW."variant_id" AND "currency" = NEW."currency" AND "valid_from" >= NEW."valid_from") THEN
    RAISE EXCEPTION 'version must be later than the latest' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION app.order_versions_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
DECLARE
  v_order app.orders%ROWTYPE;
  v_last integer;
BEGIN
  SELECT * INTO v_order FROM app.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_order.status <> 'OPEN' OR v_order.payment_status NOT IN ('AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER') THEN
    RAISE EXCEPTION 'order version not allowed in current state' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(max(version_number), 0) INTO v_last FROM app.order_versions WHERE order_id = NEW.order_id;
  IF NEW.version_number <> v_last + 1 THEN
    RAISE EXCEPTION 'order version number out of sequence' USING ERRCODE = 'check_violation';
  END IF;
  IF v_last > 0 AND NOT EXISTS (SELECT 1 FROM app.order_versions WHERE order_id = NEW.order_id AND version_number = v_last AND currency = NEW.currency) THEN
    RAISE EXCEPTION 'order currency cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION app.supplier_purchase_order_items_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
DECLARE
  v_group uuid;
  v_po_status text;
  v_alloc_group uuid;
  v_alloc_offer uuid;
  v_alloc_state text;
  v_alloc_type text;
  v_alloc_quantity integer;
  v_cost bigint;
BEGIN
  SELECT group_id, status::text INTO v_group, v_po_status FROM app.supplier_purchase_orders WHERE id = NEW.purchase_order_id FOR UPDATE;
  IF v_po_status IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'purchase order is not awaiting confirmation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT group_id, offer_id, state::text, source_type::text, quantity INTO v_alloc_group, v_alloc_offer, v_alloc_state, v_alloc_type, v_alloc_quantity
    FROM app.fulfillment_allocations WHERE id = NEW.allocation_id;
  IF v_alloc_type IS DISTINCT FROM 'SUPPLIER' OR v_alloc_state IS DISTINCT FROM 'ACTIVE' OR v_alloc_group IS DISTINCT FROM v_group OR v_alloc_offer IS DISTINCT FROM NEW.offer_id THEN
    RAISE EXCEPTION 'purchase order item outside its supplier allocation' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.quantity > v_alloc_quantity THEN
    RAISE EXCEPTION 'purchase order item exceeds allocation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cost_fils INTO v_cost FROM app.supplier_offer_costs
   WHERE offer_id = NEW.offer_id AND valid_from <= now()::timestamptz(3)
   ORDER BY valid_from DESC, created_at DESC LIMIT 1;
  IF v_cost IS NULL THEN
    RAISE EXCEPTION 'offer has no valid cost' USING ERRCODE = 'check_violation';
  END IF;
  NEW.unit_cost_fils := v_cost;
  NEW.currency := 'JOD';
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION app.financial_postings_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
DECLARE
  v_orig app.financial_postings%ROWTYPE;
BEGIN
  IF pg_trigger_depth() < 2 THEN
    PERFORM app.refund_staff_check(NEW.recorded_by, ARRAY['FINANCE']);
    IF NEW.reversal_of IS NULL THEN
      IF NEW.kind <> 'STORE_EXPENSE' THEN
        RAISE EXCEPTION 'only store expenses are posted manually' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT * INTO v_orig FROM app.financial_postings WHERE id = NEW.reversal_of;
      IF v_orig.id IS NULL OR v_orig.reversal_of IS NOT NULL THEN
        RAISE EXCEPTION 'only an original posting can be reversed' USING ERRCODE = 'check_violation';
      END IF;
      NEW.kind := v_orig.kind;
      NEW.amount_fils := -v_orig.amount_fils;
      NEW.order_id := v_orig.order_id;
      NEW.verification_id := v_orig.verification_id;
      NEW.refund_request_id := v_orig.refund_request_id;
    END IF;
  END IF;
  IF NEW.reversal_of IS NOT NULL THEN
    SELECT currency INTO NEW.currency FROM app.financial_postings WHERE id = NEW.reversal_of;
  ELSIF NEW.order_id IS NOT NULL THEN
    SELECT currency INTO NEW.currency FROM app.order_versions WHERE order_id = NEW.order_id ORDER BY version_number DESC LIMIT 1;
  ELSE
    NEW.currency := 'JOD';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION app.refund_requests_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'app', 'pg_temp'
AS $function$
DECLARE
  v_credited bigint;
  v_requested bigint;
  v_policy uuid;
  v_threshold bigint;
  v_currency text;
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
  SELECT currency INTO v_currency FROM app.order_versions WHERE order_id = NEW.order_id ORDER BY version_number DESC LIMIT 1;
  NEW.policy_id := v_policy;
  NEW.owner_approval_required := v_policy IS NULL OR v_currency IS DISTINCT FROM 'JOD' OR v_requested + NEW.amount_fils > v_threshold;
  NEW.status := 'REQUESTED';
  NEW.requested_at := now();
  NEW.status_changed_at := now();
  RETURN NEW;
END
$function$;

CREATE FUNCTION "order_items_currency"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM app.order_versions v JOIN app.variant_prices p ON p.id = NEW.price_id AND p.currency = v.currency
     WHERE v.id = NEW.version_id
  ) THEN
    RAISE EXCEPTION 'item price currency differs from the order' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "order_items_currency" BEFORE INSERT ON "order_items" FOR EACH ROW EXECUTE FUNCTION "order_items_currency"();
