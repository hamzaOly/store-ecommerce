-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "mfa_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "staff_accounts" (
    "user_id" UUID NOT NULL,
    "login_name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_accounts_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "staff_invites" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "totp_ciphertext" BYTEA,
    "totp_key_version" SMALLINT,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "used_xact" BIGINT,

    CONSTRAINT "staff_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_credentials" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "password_hash" TEXT NOT NULL,
    "totp_ciphertext" BYTEA NOT NULL,
    "totp_key_version" SMALLINT NOT NULL,
    "totp_last_step" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_xact" BIGINT NOT NULL,

    CONSTRAINT "staff_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_recovery_codes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "credential_id" UUID NOT NULL,
    "code_hash" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "staff_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_accounts_login_name_key" ON "staff_accounts"("login_name");

-- CreateIndex
CREATE INDEX "staff_accounts_created_by_idx" ON "staff_accounts"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "staff_invites_token_hash_key" ON "staff_invites"("token_hash");

-- CreateIndex
CREATE INDEX "staff_invites_user_id_idx" ON "staff_invites"("user_id");

-- CreateIndex
CREATE INDEX "staff_invites_created_by_idx" ON "staff_invites"("created_by");

-- CreateIndex
CREATE INDEX "staff_credentials_user_id_idx" ON "staff_credentials"("user_id");

-- CreateIndex
CREATE INDEX "staff_credentials_revoked_by_idx" ON "staff_credentials"("revoked_by");

-- CreateIndex
CREATE UNIQUE INDEX "staff_recovery_codes_credential_id_code_hash_key" ON "staff_recovery_codes"("credential_id", "code_hash");

-- AddForeignKey
ALTER TABLE "staff_accounts" ADD CONSTRAINT "staff_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_accounts" ADD CONSTRAINT "staff_accounts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_credentials" ADD CONSTRAINT "staff_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_credentials" ADD CONSTRAINT "staff_credentials_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_recovery_codes" ADD CONSTRAINT "staff_recovery_codes_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "staff_credentials"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "staff_accounts" ADD CONSTRAINT "staff_accounts_login_name_check" CHECK ("login_name" ~ '^[a-z][a-z0-9._-]{2,31}$');

ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_token_hash_check" CHECK (octet_length("token_hash") = 32);
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_expires_at_check" CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + interval '24 hours');
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_totp_check" CHECK (("totp_ciphertext" IS NULL) = ("totp_key_version" IS NULL) AND ("totp_ciphertext" IS NULL OR octet_length("totp_ciphertext") > 28) AND ("totp_key_version" IS NULL OR "totp_key_version" > 0));
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_state_check" CHECK (("used_at" IS NULL OR "revoked_at" IS NULL) AND ("used_at" IS NULL OR ("used_at" >= "created_at" AND "totp_ciphertext" IS NOT NULL)) AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at"));
CREATE UNIQUE INDEX "staff_invites_open_key" ON "staff_invites"("user_id") WHERE "used_at" IS NULL AND "revoked_at" IS NULL;

ALTER TABLE "staff_credentials" ADD CONSTRAINT "staff_credentials_password_hash_check" CHECK ("password_hash" LIKE '$argon2id$%' AND char_length("password_hash") <= 512);
ALTER TABLE "staff_credentials" ADD CONSTRAINT "staff_credentials_totp_check" CHECK (octet_length("totp_ciphertext") > 28 AND "totp_key_version" > 0 AND ("totp_last_step" IS NULL OR "totp_last_step" > 0));
ALTER TABLE "staff_credentials" ADD CONSTRAINT "staff_credentials_revocation_check" CHECK ((("revoked_at" IS NULL) = ("revoked_by" IS NULL)) AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at"));
CREATE UNIQUE INDEX "staff_credentials_active_key" ON "staff_credentials"("user_id") WHERE "revoked_at" IS NULL;

ALTER TABLE "staff_recovery_codes" ADD CONSTRAINT "staff_recovery_codes_values_check" CHECK (octet_length("code_hash") = 32 AND ("used_at" IS NULL OR "used_at" >= "created_at"));

ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_staff_strength_check" CHECK ((("audience" = 'STAFF') = ("auth_strength" = 'PASSWORD_AND_TOTP')) AND (("audience" = 'STAFF') = ("mfa_at" IS NOT NULL)) AND ("mfa_at" IS NULL OR "mfa_at" >= "created_at"));

CREATE FUNCTION "staff_target_check"(p_user uuid) RETURNS void LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.users WHERE id = p_user AND kind = 'STAFF' AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'target must be an active staff user' USING ERRCODE = 'check_violation';
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION "staff_target_check"(uuid) TO store_app;

CREATE FUNCTION "staff_accounts_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.created_at := now();
  PERFORM app.staff_target_check(NEW.user_id);
  IF session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.created_by);
    IF NEW.created_by = NEW.user_id THEN
      RAISE EXCEPTION 'a staff account cannot be created by its own user' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_accounts_before_insert" BEFORE INSERT ON "staff_accounts" FOR EACH ROW EXECUTE FUNCTION "staff_accounts_before_insert"();

CREATE FUNCTION "staff_invites_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.created_at := now();
  NEW.expires_at := now() + interval '24 hours';
  NEW.totp_ciphertext := NULL;
  NEW.totp_key_version := NULL;
  NEW.used_at := NULL;
  NEW.revoked_at := NULL;
  NEW.used_xact := NULL;
  PERFORM app.staff_target_check(NEW.user_id);
  IF NOT EXISTS (SELECT 1 FROM app.staff_accounts WHERE user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'an invite needs a staff account' USING ERRCODE = 'check_violation';
  END IF;
  IF session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.created_by);
    IF NEW.created_by = NEW.user_id THEN
      RAISE EXCEPTION 'nobody invites or resets themselves' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_invites_before_insert" BEFORE INSERT ON "staff_invites" FOR EACH ROW EXECUTE FUNCTION "staff_invites_before_insert"();

CREATE FUNCTION "staff_invites_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  v_actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  NEW.used_xact := CASE WHEN OLD.used_at IS NULL AND NEW.used_at IS NOT NULL THEN txid_current() ELSE OLD.used_xact END;
  IF OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL THEN
    IF (NEW.used_at, NEW.revoked_at, NEW.totp_ciphertext, NEW.totp_key_version) IS DISTINCT FROM (OLD.used_at, OLD.revoked_at, OLD.totp_ciphertext, OLD.totp_key_version) THEN
      RAISE EXCEPTION 'a used or revoked invite is final' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF ((NEW.used_at IS NOT NULL) OR (NEW.totp_ciphertext IS DISTINCT FROM OLD.totp_ciphertext)) AND OLD.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'the invite has expired' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.revoked_at IS NOT NULL AND session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(v_actor);
    IF v_actor = NEW.user_id THEN
      RAISE EXCEPTION 'nobody invites or resets themselves' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_invites_guard" BEFORE UPDATE ON "staff_invites" FOR EACH ROW EXECUTE FUNCTION "staff_invites_guard"();

CREATE FUNCTION "staff_credentials_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.created_at := now();
  NEW.revoked_at := NULL;
  NEW.revoked_by := NULL;
  NEW.created_xact := txid_current();
  PERFORM app.staff_target_check(NEW.user_id);
  IF session_user <> 'store_migrator' AND NOT EXISTS (
    SELECT 1 FROM app.staff_invites WHERE user_id = NEW.user_id AND used_xact = txid_current() AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'a credential needs an invite consumed in the same transaction' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_credentials_before_insert" BEFORE INSERT ON "staff_credentials" FOR EACH ROW EXECUTE FUNCTION "staff_credentials_before_insert"();

CREATE FUNCTION "staff_credentials_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.created_xact := OLD.created_xact;
  IF OLD.revoked_at IS NOT NULL THEN
    IF (NEW.revoked_at, NEW.revoked_by, NEW.totp_last_step) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by, OLD.totp_last_step) THEN
      RAISE EXCEPTION 'credential revocation is final' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.totp_last_step IS DISTINCT FROM OLD.totp_last_step
     AND (NEW.totp_last_step IS NULL OR (OLD.totp_last_step IS NOT NULL AND NEW.totp_last_step <= OLD.totp_last_step)) THEN
    RAISE EXCEPTION 'the TOTP step only increases' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.revoked_at IS NOT NULL AND session_user <> 'store_migrator' THEN
    PERFORM app.grant_authority_check(NEW.revoked_by);
    IF NEW.revoked_by = NEW.user_id THEN
      RAISE EXCEPTION 'nobody resets their own credential' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_credentials_guard" BEFORE UPDATE ON "staff_credentials" FOR EACH ROW EXECUTE FUNCTION "staff_credentials_guard"();

CREATE FUNCTION "staff_credentials_revoke_sessions"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    UPDATE app.user_sessions SET revoked_at = clock_timestamp()
     WHERE user_id = NEW.user_id AND audience = 'STAFF' AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER "staff_credentials_revoke_sessions" AFTER UPDATE OF "revoked_at" ON "staff_credentials" FOR EACH ROW EXECUTE FUNCTION "staff_credentials_revoke_sessions"();

CREATE FUNCTION "staff_recovery_codes_before_insert"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  NEW.created_at := now();
  NEW.used_at := NULL;
  IF session_user <> 'store_migrator' AND NOT EXISTS (
    SELECT 1 FROM app.staff_credentials WHERE id = NEW.credential_id AND created_xact = txid_current() AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'recovery codes are created only with their credential' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM app.staff_recovery_codes WHERE credential_id = NEW.credential_id) >= 10 THEN
    RAISE EXCEPTION 'a credential has at most 10 recovery codes' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_recovery_codes_before_insert" BEFORE INSERT ON "staff_recovery_codes" FOR EACH ROW EXECUTE FUNCTION "staff_recovery_codes_before_insert"();

CREATE FUNCTION "staff_recovery_codes_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.used_at IS NOT NULL AND NEW.used_at IS DISTINCT FROM OLD.used_at THEN
    RAISE EXCEPTION 'a used recovery code stays used' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "staff_recovery_codes_guard" BEFORE UPDATE ON "staff_recovery_codes" FOR EACH ROW EXECUTE FUNCTION "staff_recovery_codes_guard"();

CREATE FUNCTION "user_sessions_staff_credential"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.audience = 'STAFF' AND session_user <> 'store_migrator' AND NOT EXISTS (
    SELECT 1 FROM app.staff_credentials c JOIN app.users u ON u.id = c.user_id
     WHERE c.user_id = NEW.user_id AND c.revoked_at IS NULL AND u.kind = 'STAFF' AND u.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'a staff session needs an active staff credential' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "user_sessions_staff_credential" BEFORE INSERT ON "user_sessions" FOR EACH ROW EXECUTE FUNCTION "user_sessions_staff_credential"();

CREATE OR REPLACE FUNCTION "user_sessions_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.mfa_at IS DISTINCT FROM OLD.mfa_at) THEN
    RAISE EXCEPTION 'session revocation is final' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.mfa_at IS DISTINCT FROM OLD.mfa_at AND (NEW.mfa_at IS NULL OR NEW.mfa_at < OLD.mfa_at) THEN
    RAISE EXCEPTION 'session MFA time never moves back' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

GRANT INSERT ON "staff_accounts", "staff_invites", "staff_credentials", "staff_recovery_codes" TO store_app;
GRANT UPDATE ("totp_ciphertext", "totp_key_version", "used_at", "revoked_at") ON "staff_invites" TO store_app;
GRANT UPDATE ("totp_last_step", "revoked_at", "revoked_by") ON "staff_credentials" TO store_app;
GRANT UPDATE ("used_at") ON "staff_recovery_codes" TO store_app;
GRANT UPDATE ("mfa_at") ON "user_sessions" TO store_app;
