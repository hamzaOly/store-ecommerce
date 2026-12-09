ALTER TYPE "catalog_status" ADD VALUE 'DRAFT';

ALTER TABLE "categories" ADD CONSTRAINT "categories_no_draft_check" CHECK ("status"::text <> 'DRAFT');
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_no_draft_check" CHECK ("status"::text <> 'DRAFT');

CREATE FUNCTION "products_no_return_to_draft"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status::text = 'DRAFT' AND OLD.status::text <> 'DRAFT' THEN
    RAISE EXCEPTION 'a published product cannot return to draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "products_no_return_to_draft" BEFORE UPDATE OF "status" ON "products" FOR EACH ROW EXECUTE FUNCTION "products_no_return_to_draft"();
