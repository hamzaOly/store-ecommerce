CREATE TYPE "user_kind" AS ENUM ('CUSTOMER', 'STAFF');

CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'DISABLED');

CREATE TYPE "locale" AS ENUM ('ar', 'en');

CREATE TYPE "identity_provider" AS ENUM ('GOOGLE', 'APPLE');

CREATE TYPE "identity_status" AS ENUM ('ACTIVE', 'UNLINKED');

CREATE TYPE "otp_purpose" AS ENUM ('SIGN_IN', 'PHONE_VERIFY');

CREATE TYPE "session_audience" AS ENUM ('CUSTOMER', 'STAFF');

CREATE TYPE "auth_strength" AS ENUM ('SOCIAL', 'PHONE_OTP', 'SOCIAL_AND_PHONE_OTP');

CREATE TYPE "role_family" AS ENUM ('PRODUCT_MANAGEMENT', 'WAREHOUSE_OPERATIONS', 'SUPPLIER_OPERATIONS', 'ORDER_MANAGEMENT', 'FINANCE', 'SALES', 'SECURITY_AND_AUDIT', 'STORE_OWNER');

CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "kind" "user_kind" NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "locale" "locale" NOT NULL,
    "contact_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "external_identities" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "provider" "identity_provider" NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "identity_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_phones" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "phone_ciphertext" BYTEA NOT NULL,
    "encryption_key_version" SMALLINT NOT NULL,
    "phone_blind_index" BYTEA NOT NULL,
    "blind_index_key_version" SMALLINT NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_phones_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "purpose" "otp_purpose" NOT NULL,
    "user_id" UUID,
    "phone_blind_index" BYTEA NOT NULL,
    "blind_index_key_version" SMALLINT NOT NULL,
    "code_hash" BYTEA NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "audience" "session_audience" NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "auth_strength" "auth_strength" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "family" "role_family" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

CREATE TABLE "user_roles" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "external_identities_user_id_idx" ON "external_identities"("user_id");

CREATE UNIQUE INDEX "external_identities_issuer_subject_key" ON "external_identities"("issuer", "subject");

CREATE INDEX "user_phones_user_id_idx" ON "user_phones"("user_id");

CREATE INDEX "otp_challenges_phone_blind_index_created_at_idx" ON "otp_challenges"("phone_blind_index", "created_at");

CREATE INDEX "otp_challenges_user_id_idx" ON "otp_challenges"("user_id");

CREATE UNIQUE INDEX "user_sessions_token_hash_key" ON "user_sessions"("token_hash");

CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions"("user_id");

CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

CREATE INDEX "user_roles_user_id_idx" ON "user_roles"("user_id");

CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "users" ADD CONSTRAINT "users_contact_name_length_check" CHECK ("contact_name" IS NULL OR char_length("contact_name") BETWEEN 1 AND 200);

ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_issuer_check" CHECK (("provider" = 'GOOGLE' AND "issuer" IN ('https://accounts.google.com', 'accounts.google.com')) OR ("provider" = 'APPLE' AND "issuer" = 'https://appleid.apple.com'));
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_subject_length_check" CHECK (char_length("subject") BETWEEN 1 AND 255);

ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_blind_index_length_check" CHECK (octet_length("phone_blind_index") = 32);
ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_ciphertext_length_check" CHECK (octet_length("phone_ciphertext") > 28);
ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_key_version_check" CHECK ("encryption_key_version" > 0 AND "blind_index_key_version" > 0);
ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_verified_at_check" CHECK ("verified_at" IS NULL OR "verified_at" >= "created_at");
ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_removed_at_check" CHECK ("removed_at" IS NULL OR "removed_at" >= "created_at");
CREATE UNIQUE INDEX "user_phones_verified_blind_index_key" ON "user_phones"("phone_blind_index") WHERE "verified_at" IS NOT NULL AND "removed_at" IS NULL;
CREATE UNIQUE INDEX "user_phones_verified_user_key" ON "user_phones"("user_id") WHERE "verified_at" IS NOT NULL AND "removed_at" IS NULL;

ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_hash_length_check" CHECK (octet_length("code_hash") = 32 AND octet_length("phone_blind_index") = 32);
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_key_version_check" CHECK ("blind_index_key_version" > 0);
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_attempt_count_check" CHECK ("attempt_count" >= 0);
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_expires_at_check" CHECK ("expires_at" > "created_at");
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_consumed_at_check" CHECK ("consumed_at" IS NULL OR "consumed_at" >= "created_at");
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_phone_verify_user_check" CHECK ("purpose" <> 'PHONE_VERIFY' OR "user_id" IS NOT NULL);

ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_token_hash_length_check" CHECK (octet_length("token_hash") = 32);
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_expires_at_check" CHECK ("expires_at" > "created_at");
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_revoked_at_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at");
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_last_seen_at_check" CHECK ("last_seen_at" IS NULL OR "last_seen_at" >= "created_at");

ALTER TABLE "roles" ADD CONSTRAINT "roles_code_format_check" CHECK ("code" ~ '^[a-z][a-z0-9_]{1,63}$');
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_code_format_check" CHECK ("code" ~ '^[a-z][a-z0-9_]{0,62}:[a-z][a-z0-9_]{0,62}$');

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_no_self_grant_check" CHECK ("granted_by" <> "user_id");
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_revocation_pair_check" CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL));
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_revoked_at_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "granted_at");
CREATE UNIQUE INDEX "user_roles_active_key" ON "user_roles"("user_id", "role_id") WHERE "revoked_at" IS NULL;

GRANT INSERT ON "users", "external_identities", "user_phones", "otp_challenges", "user_sessions", "user_roles" TO store_app;
GRANT UPDATE ("status", "locale", "contact_name", "updated_at") ON "users" TO store_app;
GRANT UPDATE ("status") ON "external_identities" TO store_app;
GRANT UPDATE ("verified_at", "removed_at") ON "user_phones" TO store_app;
GRANT UPDATE ("attempt_count", "consumed_at") ON "otp_challenges" TO store_app;
GRANT UPDATE ("last_seen_at", "revoked_at") ON "user_sessions" TO store_app;
GRANT UPDATE ("revoked_by", "revoked_at") ON "user_roles" TO store_app;
