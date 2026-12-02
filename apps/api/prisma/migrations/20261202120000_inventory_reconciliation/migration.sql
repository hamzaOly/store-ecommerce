CREATE FUNCTION "inventory_reconciliation"() RETURNS TABLE ("inventory_id" uuid, "on_hand" integer, "reserved" integer, "journal_on_hand" bigint, "journal_reserved" bigint) LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT i."id", i."on_hand", i."reserved",
         coalesce(sum(m."delta_on_hand"), 0)::bigint, coalesce(sum(m."delta_reserved"), 0)::bigint
    FROM "inventory" i LEFT JOIN "stock_movements" m ON m."inventory_id" = i."id"
   GROUP BY i."id", i."on_hand", i."reserved"
  HAVING i."on_hand" <> coalesce(sum(m."delta_on_hand"), 0)
      OR i."reserved" <> coalesce(sum(m."delta_reserved"), 0)
$$;

GRANT EXECUTE ON FUNCTION "inventory_reconciliation"() TO store_app;
