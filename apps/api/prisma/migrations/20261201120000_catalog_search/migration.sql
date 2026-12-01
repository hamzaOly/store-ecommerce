CREATE FUNCTION "search_normalize"("input" text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT SET search_path = app, pg_temp AS $$
  SELECT translate(
    regexp_replace(lower("input"), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
    U&'\0623\0625\0622\0671\0629\0649',
    U&'\0627\0627\0627\0627\0647\064A'
  )
$$;
GRANT EXECUTE ON FUNCTION "search_normalize"(text) TO store_app;
