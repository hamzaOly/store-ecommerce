-- Stage 2 S2.1: baseline privileges, no tables (decision D4).
-- Re-asserts the schema privileges from infrastructure/postgres/10-roles.sql
-- so they survive `prisma migrate reset` (which drops schema app) and also
-- exist in the shadow database.

REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO store_app;
ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator IN SCHEMA app GRANT SELECT ON TABLES TO store_app;
ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Migration history is not readable by the runtime role. The table already
-- exists when Prisma applies this migration; the guard covers any database
-- where it does not.
DO $$
BEGIN
  IF to_regclass('app._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON app._prisma_migrations FROM store_app;
  END IF;
END $$;
