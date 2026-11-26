\set ON_ERROR_STOP on

\set migrator_pw `cat /run/secrets/pg_migrator_password`
\set app_pw `cat /run/secrets/pg_app_password`
SELECT length(:'migrator_pw') >= 32 AND length(:'app_pw') >= 32 AS secrets_ok \gset
\if :secrets_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'pg_migrator_password or pg_app_password secret missing or shorter than 32 characters'; END $$;
\endif

SELECT 'CREATE ROLE store_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'store_migrator') \gexec
SELECT 'CREATE ROLE store_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'store_app') \gexec

SELECT format('ALTER ROLE store_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 5 PASSWORD %L', :'migrator_pw') \gexec
SELECT format('ALTER ROLE store_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD %L', :'app_pw') \gexec
\unset migrator_pw
\unset app_pw

ALTER ROLE store_migrator SET search_path = app;
ALTER ROLE store_app SET search_path = app;

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO store_migrator, store_app', current_database()) \gexec

CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION store_migrator;
ALTER SCHEMA app OWNER TO store_migrator;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO store_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator IN SCHEMA app GRANT SELECT ON TABLES TO store_app;
ALTER DEFAULT PRIVILEGES FOR ROLE store_migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

SELECT 'CREATE DATABASE store_shadow OWNER store_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'store_shadow') \gexec
ALTER DATABASE store_shadow OWNER TO store_migrator;
REVOKE ALL ON DATABASE store_shadow FROM PUBLIC;
