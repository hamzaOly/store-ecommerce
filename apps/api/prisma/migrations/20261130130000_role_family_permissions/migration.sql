-- CreateTable
CREATE TABLE "role_family_permissions" (
    "family" "role_family" NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_family_permissions_pkey" PRIMARY KEY ("family","permission_id")
);

-- CreateIndex
CREATE INDEX "role_family_permissions_permission_id_idx" ON "role_family_permissions"("permission_id");

-- AddForeignKey
ALTER TABLE "role_family_permissions" ADD CONSTRAINT "role_family_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


INSERT INTO "permissions" ("code") VALUES
  ('orders:read_unpaid'), ('orders:read_paid'), ('orders:read_fulfilment'),
  ('customers:read_phone_unpaid'), ('customers:read_phone_paid'),
  ('customers:read_location_unpaid'), ('customers:read_location_paid'),
  ('payments:verify'),
  ('refunds:request'), ('refunds:approve'), ('refunds:approve_large'), ('refunds:execute'),
  ('stock:move'), ('catalog:edit'), ('prices:edit'), ('costs:read'), ('config:edit'), ('staff:manage'),
  ('audit:read_all'), ('audit:read_finance');

INSERT INTO "role_family_permissions" ("family", "permission_id")
SELECT m.family::"role_family", p.id
  FROM (VALUES
    ('STORE_OWNER', 'orders:read_unpaid'), ('STORE_OWNER', 'orders:read_paid'),
    ('STORE_OWNER', 'customers:read_phone_unpaid'), ('STORE_OWNER', 'customers:read_phone_paid'),
    ('STORE_OWNER', 'customers:read_location_unpaid'), ('STORE_OWNER', 'customers:read_location_paid'),
    ('STORE_OWNER', 'refunds:approve_large'), ('STORE_OWNER', 'stock:move'),
    ('STORE_OWNER', 'catalog:edit'), ('STORE_OWNER', 'prices:edit'), ('STORE_OWNER', 'costs:read'),
    ('STORE_OWNER', 'config:edit'), ('STORE_OWNER', 'staff:manage'), ('STORE_OWNER', 'audit:read_all'),
    ('FINANCE', 'orders:read_unpaid'), ('FINANCE', 'orders:read_paid'),
    ('FINANCE', 'customers:read_phone_unpaid'), ('FINANCE', 'customers:read_phone_paid'),
    ('FINANCE', 'customers:read_location_unpaid'),
    ('FINANCE', 'payments:verify'), ('FINANCE', 'refunds:request'), ('FINANCE', 'refunds:approve'),
    ('FINANCE', 'refunds:execute'), ('FINANCE', 'costs:read'), ('FINANCE', 'audit:read_finance'),
    ('SALES', 'orders:read_paid'), ('SALES', 'customers:read_phone_paid'),
    ('SALES', 'customers:read_location_paid'), ('SALES', 'refunds:request'),
    ('WAREHOUSE_OPERATIONS', 'orders:read_fulfilment'), ('WAREHOUSE_OPERATIONS', 'stock:move')
  ) AS m(family, code)
  JOIN "permissions" p ON p.code = m.code;

CREATE FUNCTION "user_roles_finance_sales_exclusive"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_family app.role_family;
BEGIN
  IF NEW.revoked_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT family INTO v_family FROM app.roles WHERE id = NEW.role_id;
  IF v_family NOT IN ('FINANCE', 'SALES') THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('user_roles:' || NEW.user_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
     WHERE ur.user_id = NEW.user_id AND ur.revoked_at IS NULL
       AND r.family = CASE WHEN v_family = 'FINANCE' THEN 'SALES'::app.role_family ELSE 'FINANCE'::app.role_family END
  ) THEN
    RAISE EXCEPTION 'Finance and Sales cannot be held by one user' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_roles_finance_sales_exclusive" BEFORE INSERT ON "user_roles" FOR EACH ROW EXECUTE FUNCTION "user_roles_finance_sales_exclusive"();
