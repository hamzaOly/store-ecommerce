CREATE FUNCTION "lock_stock_for_allocation"(p_variants uuid[]) RETURNS TABLE ("id" uuid, "variant_id" uuid, "warehouse_id" uuid, "free" integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF nullif(current_setting('app.actor_id', true), '') IS NULL THEN
    RAISE EXCEPTION 'stock locks need app.actor_id' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
    SELECT inv."id", inv."variant_id", l."warehouse_id", inv."on_hand" - inv."reserved"
      FROM "inventory" inv
      JOIN "inventory_locations" l ON l."id" = inv."location_id" AND l."status" = 'ACTIVE'
      JOIN "warehouses" w ON w."id" = l."warehouse_id" AND w."status" = 'ACTIVE'
     WHERE inv."variant_id" = ANY(p_variants)
     ORDER BY inv."id"
       FOR UPDATE OF inv;
END
$$;

REVOKE ALL ON FUNCTION "lock_stock_for_allocation"(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "lock_stock_for_allocation"(uuid[]) TO store_app;
