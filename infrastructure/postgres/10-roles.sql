-- Stage 2 S2.1: database roles for local development (decision D4).
-- Idempotent: safe to run again. Runs automatically only when the data
-- directory is first initialized (docker-entrypoint-initdb.d); on an existing
-- volume it is applied manually with psql as the bootstrap superuser.
-- Passwords are read inside psql from Compose secret files, never passed as
-- command-line arguments, and are not stored in this file.

\set ON_ERROR_STOP on

-- 1. Read and check the secrets (at least 32 characters each).
\set migrator_pw `cat /run/secrets/pg_migrator_password`
\set app_pw `cat /run/secrets/pg_app_password`
SELECT length(:'migrator_pw') >= 32 AND length(:'app_pw') >= 32 AS secrets_ok \gset
\if :secrets_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'pg_migrator_password or pg_app_password secret missing or shorter than 32 characters'; END $$;
\endif

-- 2. Roles: create if missing, then always reset attributes and password.
SELECT 'CREATE ROLE store_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'store_migrator') \gexec
SELECT 'CREATE ROLE store_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'store_app') \gexec

SELECT format('ALTER ROLE store_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 5 PASSWORD %L', :'migrator_pw') \gexec
SELECT format('ALTER ROLE store_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD %L', :'app_pw') \gexec
\unset migrator_pw
\unset app_pw

ALTER ROLE store_migrator SET search_path = app;
ALTER ROLE store_app SET search_path = app;

-- 3. Database access: only the two roles (and superusers) may connect.
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO store_migrator, store_app', current_database()) \gexec

-- 4. Application schema owned by the migration role; nothing for PUBLIC.
CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION store_migrator;
ALTER SCHEMA app OWNER TO store_migrator;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO store_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- 5. Default privileges for objects the migration role creates in app:
--    SELECT only. Every migration grants INSERT/UPDATE explicitly per table;
--    financial tables get INSERT only; DELETE is never granted by default.
ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator IN SCHEMA app GRANT SELECT ON TABLES TO store_app;
ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- 6. Shadow database for `prisma migrate dev`, owned by the migration role,
--    so the migration role does not need CREATEDB.
SELECT 'CREATE DATABASE store_shadow OWNER store_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'store_shadow') \gexec
ALTER DATABASE store_shadow OWNER TO store_migrator;
REVOKE ALL ON DATABASE store_shadow FROM PUBLIC;
