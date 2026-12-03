ALTER TABLE "user_sessions" ADD COLUMN "network_fingerprint" BYTEA,
ADD COLUMN "mfa_network_fingerprint" BYTEA;

GRANT UPDATE ("network_fingerprint", "mfa_network_fingerprint") ON "user_sessions" TO store_app;
