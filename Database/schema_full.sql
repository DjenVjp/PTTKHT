-- ============================================================================
-- HE THONG QUAN LY PHAT NGUOI - PHONG CSGT CONG AN TP. HA NOI
-- Tong hop toan bo DDL PostgreSQL (23 migrations, 57 bang, 30 enum)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- [01/23] Migration: 20261120000000_data_foundation
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

-- CreateEnum
CREATE TYPE "source_type" AS ENUM ('SIMULATED');

-- CreateEnum
CREATE TYPE "role_code" AS ENUM ('INTAKE', 'VERIFIER', 'PROCESSOR', 'APPROVER', 'ADMIN');

-- CreateEnum
CREATE TYPE "permission_code" AS ENUM ('LEGAL_REVIEW');

-- CreateTable
CREATE TABLE "org_units" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_phone_mock" TEXT,
    "address_mock" TEXT,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "org_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name_mock" TEXT NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "locked_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "role_code" "role_code" NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "authority_profile_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "permission_code" "permission_code" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authority_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "permitted_actions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scope_conditions" JSONB NOT NULL DEFAULT '{}',
    "effective_from" TIMESTAMPTZ(3) NOT NULL,
    "effective_to" TIMESTAMPTZ(3),
    "source_note" TEXT NOT NULL,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "authority_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID,
    "effective_role_code" "role_code",
    "org_unit_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "before_json" JSONB,
    "after_json" JSONB,
    "reason" TEXT,
    "request_id" TEXT NOT NULL,
    "old_version" INTEGER,
    "new_version" INTEGER,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "org_units_code_key" ON "org_units"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_org_unit_id_idx" ON "users"("org_unit_id");

-- CreateIndex
CREATE INDEX "user_roles_org_unit_id_role_code_idx" ON "user_roles"("org_unit_id", "role_code");

-- CreateIndex
CREATE INDEX "user_roles_authority_profile_id_idx" ON "user_roles"("authority_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_code_org_unit_id_key" ON "user_roles"("user_id", "role_code", "org_unit_id");

-- CreateIndex
CREATE INDEX "user_permissions_org_unit_id_idx" ON "user_permissions"("org_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_permissions_user_id_permission_code_org_unit_id_key" ON "user_permissions"("user_id", "permission_code", "org_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_expires_at_idx" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_occurred_at_idx" ON "audit_logs"("entity_type", "entity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_org_unit_id_occurred_at_idx" ON "audit_logs"("org_unit_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_idx" ON "audit_logs"("actor_user_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_authority_profile_id_fkey" FOREIGN KEY ("authority_profile_id") REFERENCES "authority_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Checks outside the Prisma schema language
ALTER TABLE "authority_profiles"
    ADD CONSTRAINT "authority_profiles_effective_window_check"
    CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from");

ALTER TABLE "sessions"
    ADD CONSTRAINT "sessions_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT "sessions_expiry_check" CHECK ("expires_at" > "created_at"),
    ADD CONSTRAINT "sessions_revocation_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at");

-- Audit rows are append-only, including for bulk SQL mutations.
CREATE FUNCTION "reject_audit_log_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "audit_logs_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_logs"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_log_mutation"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [02/23] Migration: 20261120010000_auth_login_windows
-- ----------------------------------------------------------------------------
BEGIN;

CREATE TABLE "public"."auth_login_windows" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "window_ends_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "auth_login_windows_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "auth_login_windows_attempts_check" CHECK ("attempts" > 0)
);

CREATE INDEX "auth_login_windows_window_ends_at_idx"
    ON "public"."auth_login_windows"("window_ends_at");

COMMIT;

-- ----------------------------------------------------------------------------
-- [03/23] Migration: 20261120020000_intake_verification
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

-- CreateEnum
CREATE TYPE "camera_event_status" AS ENUM ('RECEIVED', 'VERIFYING', 'NEEDS_CORRECTION', 'VERIFIED', 'REJECTED', 'DUPLICATE', 'REOPENED_FOR_VERIFICATION');

-- CreateEnum
CREATE TYPE "verification_result" AS ENUM ('VERIFIED', 'NEEDS_CORRECTION', 'REJECTED', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "observed_vehicle_type" AS ENUM ('CAR', 'MOTORCYCLE', 'OTHER', 'UNKNOWN');

-- CreateTable
CREATE TABLE "camera_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "location_mock" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "org_unit_id" UUID NOT NULL,

    CONSTRAINT "camera_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "camera_source_id" UUID NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "source_event_key" TEXT,
    "plate_observed" TEXT NOT NULL,
    "plate_normalized" TEXT NOT NULL,
    "vehicle_type_observed" "observed_vehicle_type" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "detected_at" TIMESTAMPTZ(3) NOT NULL,
    "location_text" TEXT NOT NULL,
    "location_key" TEXT NOT NULL,
    "missing_evidence_reason" TEXT,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "status" "camera_event_status" NOT NULL DEFAULT 'RECEIVED',
    "duplicate_of_event_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "intake_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "camera_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "captured_at" TIMESTAMPTZ(3) NOT NULL,
    "revision" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "violation_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "violation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "suspected_violation_type_id" UUID,
    "revision" INTEGER NOT NULL,
    "evidence_revision" INTEGER NOT NULL,
    "result" "verification_result" NOT NULL,
    "reason" TEXT NOT NULL,
    "duplicate_resolution_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "camera_sources_code_key" ON "camera_sources"("code");

-- CreateIndex
CREATE INDEX "camera_sources_org_unit_id_idx" ON "camera_sources"("org_unit_id");

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_detected_at_id_idx" ON "camera_events"("org_unit_id", "detected_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_status_detected_at_idx" ON "camera_events"("org_unit_id", "status", "detected_at" DESC);

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_plate_normalized_location_key_occ_idx" ON "camera_events"("org_unit_id", "plate_normalized", "location_key", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "camera_events_camera_source_id_source_event_key_key" ON "camera_events"("camera_source_id", "source_event_key");

-- CreateIndex
CREATE UNIQUE INDEX "camera_events_created_by_id_idempotency_key_key" ON "camera_events"("created_by_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_files_storage_key_key" ON "evidence_files"("storage_key");

-- CreateIndex
CREATE INDEX "evidence_files_sha256_idx" ON "evidence_files"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_files_event_id_revision_key" ON "evidence_files"("event_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "violation_types_code_key" ON "violation_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "verifications_event_id_revision_key" ON "verifications"("event_id", "revision");

-- AddForeignKey
ALTER TABLE "camera_sources" ADD CONSTRAINT "camera_sources_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_camera_source_id_fkey" FOREIGN KEY ("camera_source_id") REFERENCES "camera_sources"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_duplicate_of_event_id_fkey" FOREIGN KEY ("duplicate_of_event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_suspected_violation_type_id_fkey" FOREIGN KEY ("suspected_violation_type_id") REFERENCES "violation_types"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "camera_events"
    ADD CONSTRAINT "camera_events_time_order_check" CHECK ("detected_at" >= "occurred_at"),
    ADD CONSTRAINT "camera_events_duplicate_link_check" CHECK (
        ("status" = 'DUPLICATE') = ("duplicate_of_event_id" IS NOT NULL)
        AND "duplicate_of_event_id" IS DISTINCT FROM "id"
    );

ALTER TABLE "evidence_files"
    ADD CONSTRAINT "evidence_files_image_check" CHECK (
        "size_bytes" BETWEEN 1 AND 5242880 AND "sha256" ~ '^[0-9a-f]{64}$'
        AND "storage_key" ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$'
        AND (("mime" = 'image/png' AND right("storage_key", 4) = '.png')
          OR ("mime" = 'image/jpeg' AND right("storage_key", 4) = '.jpg'))
    );

ALTER TABLE "verifications"
    ADD CONSTRAINT "verifications_revision_check" CHECK (
        "revision" > 0 AND "evidence_revision" >= 0 AND length(btrim("reason")) > 0
        AND ("result" = 'VERIFIED') = ("suspected_violation_type_id" IS NOT NULL)
    );

CREATE FUNCTION "reject_verification_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'verifications is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "verifications_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "verifications"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_verification_mutation"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [04/23] Migration: 20261120030000_violation_cases
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

CREATE SEQUENCE "violation_case_number_seq" AS bigint;

-- CreateEnum
CREATE TYPE "case_status" AS ENUM ('NEW', 'PENDING_APPROVAL', 'RETURNED_FOR_VERIFICATION', 'NOTIFICATION_PENDING', 'AWAITING_CONTACT', 'UNDER_RESOLUTION', 'AWAITING_COMPLIANCE', 'CLOSED_COMPLIED', 'CLOSED_NO_PENALTY', 'TRANSFERRED');

-- CreateEnum
CREATE TYPE "case_assignment_duty" AS ENUM ('PROCESSOR', 'APPROVER');

-- CreateEnum
CREATE TYPE "case_transfer_type" AS ENUM ('INTERNAL_TRANSFER', 'EXTERNAL_HANDOFF');

-- CreateEnum
CREATE TYPE "case_receipt_command" AS ENUM ('CREATE_CASE', 'APPROVE_CASE');

-- CreateTable
CREATE TABLE "violation_cases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_number" TEXT NOT NULL DEFAULT ('HS-'::text || nextval('public.violation_case_number_seq'::regclass)),
    "event_id" UUID NOT NULL,
    "verification_revision" INTEGER NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "origin_unit_name" TEXT NOT NULL,
    "status" "case_status" NOT NULL DEFAULT 'NEW',
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "violation_type_id" UUID NOT NULL,
    "violation_name" TEXT NOT NULL,
    "plate_observed" TEXT NOT NULL,
    "plate_normalized" TEXT NOT NULL,
    "vehicle_type_observed" "observed_vehicle_type" NOT NULL,
    "location_text" TEXT NOT NULL,
    "occurred_at_snapshot" TIMESTAMPTZ(3) NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "closure_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "violation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "duty" "case_assignment_duty" NOT NULL,
    "assigned_to" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "case_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "from_unit_id" UUID NOT NULL,
    "to_unit_id" UUID,
    "approved_by" UUID NOT NULL,
    "transfer_type" "case_transfer_type" NOT NULL,
    "external_target_label_mock" TEXT,
    "reason" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_command_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "case_receipt_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "case_id" UUID NOT NULL,
    "result_version" INTEGER NOT NULL,

    CONSTRAINT "case_command_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "violation_cases_case_number_key" ON "violation_cases"("case_number");

-- CreateIndex
CREATE UNIQUE INDEX "violation_cases_event_id_key" ON "violation_cases"("event_id");

-- CreateIndex
CREATE INDEX "violation_cases_org_unit_id_status_opened_at_idx" ON "violation_cases"("org_unit_id", "status", "opened_at");

-- CreateIndex
CREATE INDEX "violation_cases_org_unit_id_occurred_at_snapshot_idx" ON "violation_cases"("org_unit_id", "occurred_at_snapshot");

-- CreateIndex
CREATE INDEX "violation_cases_org_unit_id_plate_normalized_idx" ON "violation_cases"("org_unit_id", "plate_normalized");

-- CreateIndex
CREATE INDEX "case_assignments_case_id_assigned_at_idx" ON "case_assignments"("case_id", "assigned_at");

-- CreateIndex
CREATE INDEX "case_assignments_assigned_to_duty_ended_at_idx" ON "case_assignments"("assigned_to", "duty", "ended_at");

-- CreateIndex
CREATE INDEX "case_transfers_case_id_occurred_at_idx" ON "case_transfers"("case_id", "occurred_at");

-- CreateIndex
CREATE INDEX "case_command_receipts_case_id_idx" ON "case_command_receipts"("case_id");

-- AddForeignKey
ALTER TABLE "violation_cases" ADD CONSTRAINT "violation_cases_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "violation_cases" ADD CONSTRAINT "violation_cases_event_id_verification_revision_fkey" FOREIGN KEY ("event_id", "verification_revision") REFERENCES "verifications"("event_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "violation_cases" ADD CONSTRAINT "violation_cases_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "violation_cases" ADD CONSTRAINT "violation_cases_violation_type_id_fkey" FOREIGN KEY ("violation_type_id") REFERENCES "violation_types"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_assignments" ADD CONSTRAINT "case_assignments_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_assignments" ADD CONSTRAINT "case_assignments_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_assignments" ADD CONSTRAINT "case_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_transfers" ADD CONSTRAINT "case_transfers_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_transfers" ADD CONSTRAINT "case_transfers_from_unit_id_fkey" FOREIGN KEY ("from_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_transfers" ADD CONSTRAINT "case_transfers_to_unit_id_fkey" FOREIGN KEY ("to_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_transfers" ADD CONSTRAINT "case_transfers_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_command_receipts" ADD CONSTRAINT "case_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "case_command_receipts" ADD CONSTRAINT "case_command_receipts_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER SEQUENCE "violation_case_number_seq" OWNED BY "violation_cases"."case_number";

ALTER TABLE "violation_cases"
    ADD CONSTRAINT "violation_case_revision_version_check" CHECK ("verification_revision" > 0 AND "version" > 0),
    ADD CONSTRAINT "violation_case_handoff_closure_check" CHECK (
        "status" <> 'TRANSFERRED' OR ("closed_at" IS NOT NULL AND length(btrim(coalesce("closure_reason", ''))) > 0)
    );

CREATE UNIQUE INDEX "case_assignments_current_duty_key"
    ON "case_assignments"("case_id", "duty") WHERE "ended_at" IS NULL;

ALTER TABLE "case_assignments"
    ADD CONSTRAINT "case_assignment_history_check" CHECK (
        ("ended_at" IS NULL OR "ended_at" >= "assigned_at") AND length(btrim("reason")) > 0
    );

ALTER TABLE "case_transfers"
    ADD CONSTRAINT "case_transfer_target_check" CHECK (
        length(btrim("reason")) > 0 AND (
            ("transfer_type" = 'INTERNAL_TRANSFER' AND "to_unit_id" IS NOT NULL
                AND "from_unit_id" <> "to_unit_id" AND "external_target_label_mock" IS NULL)
            OR ("transfer_type" = 'EXTERNAL_HANDOFF' AND "to_unit_id" IS NULL
                AND length(btrim(coalesce("external_target_label_mock", ''))) > 0)
        )
    );

CREATE FUNCTION "protect_case_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'case history is retained' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "case_transfers_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "case_transfers"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_case_history"();

CREATE TRIGGER "case_assignments_no_delete"
BEFORE DELETE OR TRUNCATE ON "case_assignments"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_case_history"();

CREATE FUNCTION "protect_case_assignment_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
        OR (to_jsonb(OLD) - 'ended_at') IS DISTINCT FROM (to_jsonb(NEW) - 'ended_at') THEN
        RAISE EXCEPTION 'case assignment may only be ended once' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "case_assignments_end_only"
BEFORE UPDATE ON "case_assignments"
FOR EACH ROW EXECUTE FUNCTION "protect_case_assignment_update"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [05/23] Migration: 20261121000000_simulated_notices
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

CREATE SEQUENCE "notice_number_seq" AS bigint;

-- CreateEnum
CREATE TYPE "notice_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'APPROVED', 'ISSUED', 'VOIDED');

-- CreateEnum
CREATE TYPE "delivery_channel" AS ENUM ('SIMULATED_POST', 'SIMULATED_IN_PERSON');

-- CreateEnum
CREATE TYPE "delivery_attempt_status" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "notice_receipt_command" AS ENUM ('APPROVE_NOTICE', 'ISSUE_NOTICE', 'RECORD_DISPATCH');

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "notice_number" TEXT NOT NULL DEFAULT ('TB-MP-'::text || nextval('notice_number_seq'::regclass)),
    "status" "notice_status" NOT NULL DEFAULT 'DRAFT',
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "recipient_snapshot_json" JSONB NOT NULL,
    "content" TEXT NOT NULL,
    "issued_snapshot_json" JSONB,
    "approved_by" UUID,
    "issued_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "notice_id" UUID NOT NULL,
    "channel" "delivery_channel" NOT NULL,
    "status" "delivery_attempt_status" NOT NULL,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL,
    "result_at" TIMESTAMPTZ(3) NOT NULL,
    "failure_reason" TEXT,
    "receipt_reference_mock" TEXT,
    "recorded_by" UUID NOT NULL,

    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_command_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "notice_receipt_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "notice_id" UUID NOT NULL,
    "notice_version" INTEGER NOT NULL,
    "case_version" INTEGER NOT NULL,
    "case_status" "case_status" NOT NULL,
    "attempt_id" UUID,

    CONSTRAINT "notice_command_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "notices_notice_number_key" ON "notices"("notice_number");

-- CreateIndex
CREATE INDEX "notices_case_id_status_idx" ON "notices"("case_id", "status");

-- CreateIndex
CREATE INDEX "delivery_attempts_notice_id_attempted_at_idx" ON "delivery_attempts"("notice_id", "attempted_at");

-- CreateIndex
CREATE INDEX "notice_command_receipts_notice_id_idx" ON "notice_command_receipts"("notice_id");

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "notices"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notice_command_receipts" ADD CONSTRAINT "notice_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notice_command_receipts" ADD CONSTRAINT "notice_command_receipts_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "notices"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notice_command_receipts" ADD CONSTRAINT "notice_command_receipts_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "delivery_attempts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER SEQUENCE "notice_number_seq" OWNED BY "notices"."notice_number";

CREATE UNIQUE INDEX "notices_active_case_key" ON "notices"("case_id")
    WHERE "status" <> 'VOIDED';
CREATE UNIQUE INDEX "delivery_attempts_success_key" ON "delivery_attempts"("notice_id")
    WHERE "status" = 'SUCCESS';

ALTER TABLE "notices"
    ADD CONSTRAINT "notices_content_check" CHECK (
        "version" > 0 AND length(btrim("content")) BETWEEN 1 AND 2000
        AND jsonb_typeof("recipient_snapshot_json") = 'object'
    ),
    ADD CONSTRAINT "notices_approval_check" CHECK (
        "status" NOT IN ('APPROVED', 'ISSUED') OR "approved_by" IS NOT NULL
    ),
    ADD CONSTRAINT "notices_issue_check" CHECK (
        ("status" = 'ISSUED' AND "issued_at" IS NOT NULL AND "issued_snapshot_json" IS NOT NULL
            AND jsonb_typeof("issued_snapshot_json") = 'object')
        OR ("status" <> 'ISSUED' AND "issued_at" IS NULL AND "issued_snapshot_json" IS NULL)
    );

ALTER TABLE "delivery_attempts"
    ADD CONSTRAINT "delivery_attempts_final_outcome_check" CHECK (
        "result_at" >= "attempted_at"
        AND ("receipt_reference_mock" IS NULL OR "receipt_reference_mock" ~ '^DEMO-[A-Z0-9-]{3,40}$')
        AND (
            ("status" = 'FAILED' AND length(btrim(coalesce("failure_reason", ''))) BETWEEN 1 AND 500)
            OR ("status" = 'SUCCESS' AND "failure_reason" IS NULL AND "receipt_reference_mock" IS NOT NULL)
        )
    );

ALTER TABLE "notice_command_receipts"
    ADD CONSTRAINT "notice_receipt_result_check" CHECK (
        "notice_version" > 0 AND "case_version" > 0
        AND (("command" = 'RECORD_DISPATCH') = ("attempt_id" IS NOT NULL))
    );

CREATE FUNCTION "protect_notice_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'notice history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "delivery_attempts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "delivery_attempts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_notice_history"();

CREATE TRIGGER "notice_receipts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "notice_command_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_notice_history"();

CREATE TRIGGER "notices_no_delete"
BEFORE DELETE OR TRUNCATE ON "notices"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_notice_history"();

CREATE FUNCTION "protect_issued_notice"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'ISSUED' AND (to_jsonb(OLD) - 'version' - 'updated_at')
        IS DISTINCT FROM (to_jsonb(NEW) - 'version' - 'updated_at') THEN
        RAISE EXCEPTION 'issued notice snapshot is immutable' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "notices_issued_snapshot_immutable"
BEFORE UPDATE ON "notices"
FOR EACH ROW EXECUTE FUNCTION "protect_issued_notice"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [06/23] Migration: 20261121010000_simulated_proceedings
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

-- CreateEnum
CREATE TYPE "proceeding_kind" AS ENUM ('CONTACT', 'PROCEDURE_DRAFT');

-- CreateEnum
CREATE TYPE "contact_channel" AS ENUM ('SIMULATED_DESK', 'SIMULATED_PHONE');

-- CreateEnum
CREATE TYPE "contact_outcome" AS ENUM ('RESPONSE_RECORDED', 'INFORMATION_PROVIDED');

-- CreateEnum
CREATE TYPE "procedure_draft_code" AS ENUM ('REVIEW_CASE_MATERIALS', 'PREPARE_INTERNAL_NOTE');

-- CreateEnum
CREATE TYPE "sanction_decision_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL');

-- CreateTable
CREATE TABLE "proceeding_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "kind" "proceeding_kind" NOT NULL,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "reference_mock" TEXT NOT NULL,
    "contact_channel" "contact_channel",
    "contact_outcome" "contact_outcome",
    "procedure_code" "procedure_draft_code",
    "delivery_attempt_id" UUID,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,

    CONSTRAINT "proceeding_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proceeding_command_receipts" (
    "actor_id" UUID NOT NULL,
    "kind" "proceeding_kind" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "record_id" UUID NOT NULL,
    "result_version" INTEGER NOT NULL,

    CONSTRAINT "proceeding_command_receipts_pkey" PRIMARY KEY ("actor_id","kind","key")
);

-- CreateTable
CREATE TABLE "sanction_decisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "status" "sanction_decision_status" NOT NULL DEFAULT 'DRAFT',
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sanction_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proceeding_records_case_id_recorded_at_id_idx" ON "proceeding_records"("case_id", "recorded_at", "id");

-- CreateIndex
CREATE INDEX "proceeding_command_receipts_record_id_idx" ON "proceeding_command_receipts"("record_id");

-- CreateIndex
CREATE INDEX "sanction_decisions_case_id_idx" ON "sanction_decisions"("case_id");

-- AddForeignKey
ALTER TABLE "proceeding_records" ADD CONSTRAINT "proceeding_records_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "proceeding_records" ADD CONSTRAINT "proceeding_records_delivery_attempt_id_fkey" FOREIGN KEY ("delivery_attempt_id") REFERENCES "delivery_attempts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "proceeding_records" ADD CONSTRAINT "proceeding_records_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "proceeding_command_receipts" ADD CONSTRAINT "proceeding_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "proceeding_command_receipts" ADD CONSTRAINT "proceeding_command_receipts_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "proceeding_records"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decisions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "proceeding_records_one_contact_per_case" ON "proceeding_records"("case_id")
    WHERE "kind" = 'CONTACT';

ALTER TABLE "proceeding_records" ADD CONSTRAINT "proceeding_record_shape" CHECK (
    "reference_mock" ~ '^DEMO-[A-Z0-9-]{3,40}$'
    AND (
        ("kind" = 'CONTACT' AND "contact_channel" IS NOT NULL AND "contact_outcome" IS NOT NULL
            AND "delivery_attempt_id" IS NOT NULL AND "procedure_code" IS NULL)
        OR ("kind" = 'PROCEDURE_DRAFT' AND "procedure_code" IS NOT NULL
            AND "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL)
    )
);
ALTER TABLE "proceeding_command_receipts" ADD CONSTRAINT "proceeding_receipt_version_positive" CHECK ("result_version" > 0);
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decision_version_positive" CHECK ("version" > 0);

CREATE FUNCTION "check_proceeding_contact_delivery"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.kind = 'CONTACT' AND NOT EXISTS (
        SELECT 1 FROM "delivery_attempts" AS a JOIN "notices" AS n ON n.id = a.notice_id
        WHERE a.id = NEW.delivery_attempt_id AND a.status = 'SUCCESS'
          AND n.case_id = NEW.case_id AND n.status = 'ISSUED'
          AND a.attempted_at >= n.issued_at AND NEW.recorded_at >= a.result_at
    ) THEN
        RAISE EXCEPTION 'contact requires successful delivery on this case' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "proceeding_contact_delivery_check"
BEFORE INSERT ON "proceeding_records"
FOR EACH ROW EXECUTE FUNCTION "check_proceeding_contact_delivery"();

CREATE FUNCTION "protect_proceeding_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'proceeding history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "proceeding_records_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "proceeding_records"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

CREATE TRIGGER "proceeding_receipts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "proceeding_command_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [07/23] Migration: 20261121020000_processor_assignment_recovery
-- ----------------------------------------------------------------------------
BEGIN;

ALTER TYPE "case_receipt_command" ADD VALUE 'RECOVER_PROCESSOR_ASSIGNMENT';

ALTER TABLE "case_command_receipts"
    ADD COLUMN "result_status" "case_status",
    ADD CONSTRAINT "case_recovery_receipt_result_check" CHECK (
        ("command"::text = 'RECOVER_PROCESSOR_ASSIGNMENT'
            AND "result_status" IS NOT NULL
            AND "result_status" IN ('AWAITING_CONTACT', 'UNDER_RESOLUTION'))
        OR ("command"::text <> 'RECOVER_PROCESSOR_ASSIGNMENT' AND "result_status" IS NULL)
    );

COMMIT;

-- ----------------------------------------------------------------------------
-- [08/23] Migration: 20261122000000_simulated_no_penalty
-- ----------------------------------------------------------------------------
BEGIN;

ALTER TYPE "case_receipt_command" ADD VALUE 'CLOSE_NO_PENALTY';
ALTER TYPE "proceeding_kind" ADD VALUE 'NO_PENALTY_PROPOSAL';

ALTER TABLE "case_command_receipts"
    DROP CONSTRAINT "case_recovery_receipt_result_check",
    ADD CONSTRAINT "case_receipt_result_check" CHECK (
        CASE "command"::text
            WHEN 'RECOVER_PROCESSOR_ASSIGNMENT' THEN
                "result_status" IS NOT NULL AND "result_status" IN ('AWAITING_CONTACT', 'UNDER_RESOLUTION')
            WHEN 'CLOSE_NO_PENALTY' THEN
                "result_status" IS NOT NULL AND "result_status" = 'CLOSED_NO_PENALTY'
            ELSE "result_status" IS NULL
        END
    );

ALTER TABLE "violation_cases" ADD CONSTRAINT "case_no_penalty_closure_check" CHECK (
    "status" <> 'CLOSED_NO_PENALTY' OR ("closed_at" IS NOT NULL AND length(btrim(coalesce("closure_reason", ''))) BETWEEN 1 AND 500)
);

ALTER TABLE "proceeding_records"
    ADD COLUMN "basis_code" TEXT,
    ADD COLUMN "proposal_reason" TEXT,
    ADD COLUMN "evidence_id" UUID,
    ADD COLUMN "proposal_version" INTEGER,
    ADD CONSTRAINT "proceeding_records_evidence_id_fkey"
        FOREIGN KEY ("evidence_id") REFERENCES "evidence_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    DROP CONSTRAINT "proceeding_record_shape",
    ADD CONSTRAINT "proceeding_record_shape" CHECK (
        "reference_mock" ~ '^DEMO-[A-Z0-9-]{3,40}$' AND
        CASE "kind"::text
            WHEN 'NO_PENALTY_PROPOSAL' THEN
                "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL
                AND "procedure_code" IS NULL AND coalesce("basis_code", '') = 'VEHICLE_MISIDENTIFIED'
                AND length(btrim(coalesce("proposal_reason", ''))) BETWEEN 1 AND 500
                AND "evidence_id" IS NOT NULL AND "proposal_version" IS NOT NULL AND "proposal_version" > 1
            ELSE
                "basis_code" IS NULL AND "proposal_reason" IS NULL AND "evidence_id" IS NULL AND "proposal_version" IS NULL
                AND (
                    ("kind" = 'CONTACT' AND "contact_channel" IS NOT NULL AND "contact_outcome" IS NOT NULL
                        AND "delivery_attempt_id" IS NOT NULL AND "procedure_code" IS NULL)
                    OR ("kind" = 'PROCEDURE_DRAFT' AND "procedure_code" IS NOT NULL
                        AND "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL)
                )
        END
    );

CREATE UNIQUE INDEX "proceeding_records_case_id_proposal_version_key" ON "proceeding_records"("case_id", "proposal_version");

COMMIT;

-- ----------------------------------------------------------------------------
-- [09/23] Migration: 20261122010000_internal_publications
-- ----------------------------------------------------------------------------
BEGIN;

CREATE TYPE "publication_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL');
CREATE TYPE "publication_command" AS ENUM ('CREATE_PUBLICATION', 'EDIT_PUBLICATION', 'SUBMIT_PUBLICATION');

CREATE TABLE "publications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    "case_id" UUID NOT NULL,
    "status" "publication_status" NOT NULL DEFAULT 'DRAFT',
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by" UUID,
    CONSTRAINT "publications_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publications_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_submission_shape" CHECK (
        "row_version" > 0 AND (
            ("status" = 'DRAFT' AND "submitted_at" IS NULL AND "submitted_by" IS NULL)
            OR ("status" = 'PENDING_APPROVAL' AND "row_version" > 1 AND "submitted_at" IS NOT NULL AND "submitted_by" IS NOT NULL)
        )
    )
);
CREATE UNIQUE INDEX "publications_case_id_key" ON "publications"("case_id");

CREATE TABLE "publication_revisions" (
    "publication_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "schema_version" INTEGER NOT NULL DEFAULT 1 CHECK ("schema_version" = 1),
    "source_revision" INTEGER NOT NULL CHECK ("source_revision" > 0),
    "vehicle_type" "observed_vehicle_type",
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,
    PRIMARY KEY ("publication_id", "revision"),
    CONSTRAINT "publication_revisions_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_revisions_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "publication_command_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "publication_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
    "publication_id" UUID NOT NULL,
    "status" "publication_status" NOT NULL,
    "row_version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    PRIMARY KEY ("actor_id", "command", "key"),
    CONSTRAINT "publication_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_command_receipts_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_receipt_shape" CHECK ("revision" > 0 AND (
        ("command" = 'SUBMIT_PUBLICATION' AND "status" = 'PENDING_APPROVAL' AND "row_version" = "revision" + 1)
        OR ("command" <> 'SUBMIT_PUBLICATION' AND "status" = 'DRAFT' AND "row_version" = "revision")
    ))
);
CREATE INDEX "publication_command_receipts_publication_id_idx" ON "publication_command_receipts"("publication_id");

CREATE FUNCTION "protect_publication_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Publication history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "publication_revisions_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "publication_revisions"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE TRIGGER "publication_receipts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "publication_command_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE TRIGGER "publications_no_delete"
BEFORE DELETE OR TRUNCATE ON "publications"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE FUNCTION "check_publication_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'DRAFT' OR NEW.id <> OLD.id OR NEW.case_id <> OLD.case_id
       OR NEW.row_version <> OLD.row_version + 1 THEN
        RAISE EXCEPTION 'Publication update requires an active draft and the next version' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "publication_update_check"
BEFORE UPDATE ON "publications"
FOR EACH ROW EXECUTE FUNCTION "check_publication_update"();

CREATE FUNCTION "check_publication_revision_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM "publications" WHERE id = NEW.publication_id AND status = 'DRAFT' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Publication revision requires an active draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "publication_revision_insert_check"
BEFORE INSERT ON "publication_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_publication_revision_insert"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [10/23] Migration: 20261122020000_publication_edition_preparation
-- ----------------------------------------------------------------------------
BEGIN;

-- CreateEnum
CREATE TYPE "publication_edition_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'WITHDRAWN', 'DISCARDED');

-- CreateEnum
CREATE TYPE "publication_edition_purpose" AS ENUM ('INITIAL_NOTICE_UPDATE');

-- CreateEnum
CREATE TYPE "publication_edition_command" AS ENUM ('CREATE_PUBLICATION_EDITION', 'EDIT_PUBLICATION_EDITION', 'SUBMIT_PUBLICATION_EDITION');

-- CreateTable
CREATE TABLE "publication_fixture_bindings" (
    "event_id" UUID NOT NULL,
    "catalog_version" INTEGER NOT NULL,
    "fixture_code" TEXT NOT NULL,

    CONSTRAINT "publication_fixture_bindings_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "publication_editions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "edition_no" INTEGER NOT NULL,
    "purpose" "publication_edition_purpose" NOT NULL,
    "status" "publication_edition_status" NOT NULL DEFAULT 'DRAFT',
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "current_content_version" INTEGER NOT NULL DEFAULT 1,
    "submitted_content_version" INTEGER,
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by" UUID,
    "submitted_assignment_id" UUID,

    CONSTRAINT "publication_editions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_edition_revisions" (
    "edition_id" UUID NOT NULL,
    "content_version" INTEGER NOT NULL,
    "schema_version" INTEGER NOT NULL,
    "policy_version" TEXT NOT NULL,
    "source_revision" INTEGER NOT NULL,
    "fixture_event_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "case_approval_id" UUID NOT NULL,
    "delivery_attempt_id" UUID NOT NULL,
    "source_fingerprint" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "preview_digest" CHAR(64) NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,

    CONSTRAINT "publication_edition_revisions_pkey" PRIMARY KEY ("edition_id","content_version")
);

-- CreateTable
CREATE TABLE "publication_edition_command_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "publication_edition_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "edition_id" UUID NOT NULL,
    "status" "publication_edition_status" NOT NULL,
    "row_version" INTEGER NOT NULL,
    "content_version" INTEGER NOT NULL,

    CONSTRAINT "publication_edition_command_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "publication_editions_case_id_edition_no_key" ON "publication_editions"("case_id", "edition_no");

-- CreateIndex
CREATE UNIQUE INDEX "publication_editions_one_open" ON "publication_editions"("case_id") WHERE (status IN ('DRAFT', 'PENDING_APPROVAL'));

-- CreateIndex
CREATE UNIQUE INDEX "publication_editions_one_published" ON "publication_editions"("case_id") WHERE (status = 'PUBLISHED');

-- CreateIndex
CREATE INDEX "publication_edition_receipts_revision_idx" ON "publication_edition_command_receipts"("edition_id", "content_version");

-- AddForeignKey
ALTER TABLE "publication_fixture_bindings" ADD CONSTRAINT "publication_fixture_bindings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_submitted_assignment_id_fkey" FOREIGN KEY ("submitted_assignment_id") REFERENCES "case_assignments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_current_revision_fkey" FOREIGN KEY ("id", "current_content_version") REFERENCES "publication_edition_revisions"("edition_id", "content_version") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_submitted_revision_fkey" FOREIGN KEY ("id", "submitted_content_version") REFERENCES "publication_edition_revisions"("edition_id", "content_version") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "publication_editions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_fixture_event_id_fkey" FOREIGN KEY ("fixture_event_id") REFERENCES "publication_fixture_bindings"("event_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "verifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_case_approval_id_fkey" FOREIGN KEY ("case_approval_id") REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_delivery_attempt_id_fkey" FOREIGN KEY ("delivery_attempt_id") REFERENCES "delivery_attempts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_revisions" ADD CONSTRAINT "publication_edition_revisions_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_command_receipts" ADD CONSTRAINT "publication_edition_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_command_receipts" ADD CONSTRAINT "publication_edition_receipts_revision_fkey" FOREIGN KEY ("edition_id", "content_version") REFERENCES "publication_edition_revisions"("edition_id", "content_version") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE publication_fixture_bindings ADD CONSTRAINT publication_fixture_binding_shape
    CHECK (catalog_version > 0 AND fixture_code ~ '^[A-Z][A-Z0-9_]{0,63}$');

-- Reserved lifecycle values stay unusable until the publication gate opens.
ALTER TABLE publication_editions ADD CONSTRAINT publication_editions_gate_0c
    CHECK (status IN ('DRAFT', 'PENDING_APPROVAL'));
ALTER TABLE publication_editions ADD CONSTRAINT publication_edition_version_shape CHECK (
    edition_no > 0 AND current_content_version > 0 AND (
        (status = 'DRAFT' AND row_version = current_content_version AND submitted_content_version IS NULL
            AND submitted_at IS NULL AND submitted_by IS NULL AND submitted_assignment_id IS NULL)
        OR (status = 'PENDING_APPROVAL' AND row_version = current_content_version + 1
            AND submitted_content_version IS NOT NULL AND submitted_content_version = current_content_version
            AND submitted_at IS NOT NULL AND submitted_by IS NOT NULL AND submitted_assignment_id IS NOT NULL)
    )
);

ALTER TABLE publication_edition_revisions ADD CONSTRAINT publication_edition_revision_shape CHECK (
    content_version > 0 AND source_revision > 0 AND schema_version = 1 AND policy_version = '8D-2A-PROPOSED-1'
    AND source_fingerprint ~ '^[0-9a-f]{64}$' AND preview_digest ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof(payload) = 'object'
    AND payload ?& ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus']
    AND payload - ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus'] = '{}'::jsonb
    AND (payload->>'vehicleType' IN ('CAR', 'MOTORCYCLE', 'OTHER')) IS TRUE
    AND (payload->>'demoPlate' ~ '^DEMO-[0-9]{6}$') IS TRUE
    AND (payload->>'violationDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        AND pg_input_is_valid(payload->>'violationDate', 'date')) IS TRUE
    AND (payload->>'demoArea' IN ('DEMO_AREA_A', 'DEMO_AREA_B')) IS TRUE
    AND (payload->>'behaviorGroup' IN ('SIGNAL', 'LANE', 'SPEED')) IS TRUE
    AND (payload->>'demoStatus' = 'NOTICE_RECORDED') IS TRUE
);

ALTER TABLE publication_edition_command_receipts ADD CONSTRAINT publication_edition_receipt_shape CHECK (
    request_hash ~ '^[0-9a-f]{64}$' AND (
        (command = 'CREATE_PUBLICATION_EDITION' AND status = 'DRAFT' AND row_version = 1 AND content_version = 1)
        OR (command = 'EDIT_PUBLICATION_EDITION' AND status = 'DRAFT' AND row_version = content_version AND content_version > 1)
        OR (command = 'SUBMIT_PUBLICATION_EDITION' AND status = 'PENDING_APPROVAL' AND row_version = content_version + 1)
    )
);

CREATE TRIGGER publication_fixture_bindings_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON publication_fixture_bindings
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE TRIGGER publication_edition_revisions_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON publication_edition_revisions
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE TRIGGER publication_edition_receipts_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON publication_edition_command_receipts
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE TRIGGER publication_editions_no_delete
BEFORE DELETE OR TRUNCATE ON publication_editions
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE FUNCTION check_publication_edition_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'DRAFT' OR NEW.row_version <> 1 OR NEW.current_content_version <> 1 THEN
            RAISE EXCEPTION 'Publication edition must start at draft revision 1' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status <> 'DRAFT' OR NEW.id <> OLD.id OR NEW.case_id <> OLD.case_id
        OR NEW.edition_no <> OLD.edition_no OR NEW.purpose <> OLD.purpose
        OR NEW.row_version <> OLD.row_version + 1 THEN
        RAISE EXCEPTION 'Publication edition update requires an active draft and the next row version' USING ERRCODE = '23514';
    END IF;

    IF NEW.status = 'PENDING_APPROVAL' AND (
        NEW.current_content_version <> OLD.current_content_version OR NOT EXISTS (
            SELECT 1 FROM case_assignments a
            WHERE a.id = NEW.submitted_assignment_id AND a.case_id = NEW.case_id
                AND a.duty = 'PROCESSOR' AND a.ended_at IS NULL AND a.assigned_to = NEW.submitted_by
        )
    ) THEN
        RAISE EXCEPTION 'Submission must pin the current revision and open Processor assignment' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER publication_edition_write_check
BEFORE INSERT OR UPDATE ON publication_editions
FOR EACH ROW EXECUTE FUNCTION check_publication_edition_write();

CREATE FUNCTION check_publication_edition_revision_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    candidate publication_editions%ROWTYPE;
BEGIN
    SELECT * INTO candidate FROM publication_editions WHERE id = NEW.edition_id FOR UPDATE;
    IF NOT FOUND OR candidate.status <> 'DRAFT' OR NEW.content_version <> (
        SELECT COALESCE(MAX(content_version), 0) + 1 FROM publication_edition_revisions WHERE edition_id = NEW.edition_id
    ) THEN
        RAISE EXCEPTION 'Publication requires the next revision of an active draft' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM violation_cases c
        JOIN verifications v ON v.id = NEW.verification_id AND v.event_id = c.event_id
            AND v.revision = c.verification_revision AND v.suspected_violation_type_id = c.violation_type_id
            AND v.result = 'VERIFIED'
        JOIN audit_logs a ON a.id = NEW.case_approval_id AND a.entity_type = 'ViolationCase'
            AND a.entity_id = c.id AND a.action = 'APPROVE_CASE' AND a.effective_role_code = 'APPROVER'
            AND a.after_json->>'verificationRevision' = v.revision::text
        JOIN notices n ON n.case_id = c.id AND n.status = 'ISSUED' AND n.source_type = 'SIMULATED'
        JOIN delivery_attempts d ON d.id = NEW.delivery_attempt_id AND d.notice_id = n.id AND d.status = 'SUCCESS'
        WHERE c.id = candidate.case_id AND c.event_id = NEW.fixture_event_id AND v.revision = NEW.source_revision
            AND n.issued_at <= d.attempted_at AND d.attempted_at <= d.result_at AND d.result_at <= clock_timestamp()
    ) THEN
        RAISE EXCEPTION 'Publication revision sources must match the same Case' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER publication_edition_revision_insert_check
BEFORE INSERT ON publication_edition_revisions
FOR EACH ROW EXECUTE FUNCTION check_publication_edition_revision_insert();

CREATE FUNCTION check_publication_edition_revision_linked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM publication_editions WHERE id = NEW.edition_id AND current_content_version >= NEW.content_version
    ) THEN
        RAISE EXCEPTION 'Publication revision must be attached to the edition before commit' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER publication_edition_revision_linked
AFTER INSERT ON publication_edition_revisions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_publication_edition_revision_linked();

COMMIT;

-- ----------------------------------------------------------------------------
-- [11/23] Migration: 20261123000000_internal_publication_lifecycle
-- ----------------------------------------------------------------------------
BEGIN;

DO $$
BEGIN
    IF current_database() <> 'quanlyphatnguoi_8d2_demo' OR current_user <> 'qlpn_8d2_app'
        OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
        OR inet_server_port() IS DISTINCT FROM 55432 THEN
        RAISE EXCEPTION 'Publication lifecycle migration requires the verified 8d2-demo database';
    END IF;
END;
$$;

ALTER TABLE publication_edition_command_receipts DROP CONSTRAINT publication_edition_receipt_shape;
ALTER TYPE publication_edition_command RENAME TO publication_edition_command_previous;
CREATE TYPE publication_edition_command AS ENUM (
    'CREATE_PUBLICATION_EDITION', 'EDIT_PUBLICATION_EDITION', 'SUBMIT_PUBLICATION_EDITION',
    'APPROVE_PUBLICATION_EDITION', 'WITHDRAW_PUBLICATION_EDITION', 'DISCARD_PUBLICATION_EDITION'
);
ALTER TABLE publication_edition_command_receipts ALTER COLUMN command TYPE publication_edition_command
    USING command::text::publication_edition_command;
DROP TYPE publication_edition_command_previous;

-- AlterTable
ALTER TABLE "publication_fixture_bindings" ADD COLUMN     "demo_round_id" UUID;

-- AlterTable
ALTER TABLE "publication_editions" ADD COLUMN     "base_edition_id" UUID,
ADD COLUMN     "base_row_version" INTEGER,
ADD COLUMN     "correction_reason" TEXT,
ADD COLUMN     "demo_round_id" UUID,
ADD COLUMN     "end_code" TEXT,
ADD COLUMN     "end_reason" TEXT,
ADD COLUMN     "ended_at" TIMESTAMPTZ(3),
ADD COLUMN     "ended_by" UUID,
ADD COLUMN     "expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "published_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "publication_edition_command_receipts" ADD COLUMN     "replaced_edition_id" UUID,
ADD COLUMN     "replaced_row_version" INTEGER;

-- CreateTable
CREATE TABLE "publication_demo_rounds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "publication_demo_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_edition_approvals" (
    "edition_id" UUID NOT NULL,
    "content_version" INTEGER NOT NULL,
    "preview_digest" CHAR(64) NOT NULL,
    "policy_version" TEXT NOT NULL,
    "approved_by" UUID NOT NULL,
    "authority_profile_id" UUID NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "publication_edition_approvals_pkey" PRIMARY KEY ("edition_id")
);

-- CreateTable
CREATE TABLE "publication_audit_grants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "round_id" UUID NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "edition_id" UUID,

    CONSTRAINT "publication_audit_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "publication_audit_grants_round_id_org_unit_id_case_id_editi_idx" ON "publication_audit_grants"("round_id", "org_unit_id", "case_id", "edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "publication_editions_case_id_id_key" ON "publication_editions"("case_id", "id");

-- AddForeignKey
ALTER TABLE "publication_fixture_bindings" ADD CONSTRAINT "publication_fixture_bindings_demo_round_id_fkey" FOREIGN KEY ("demo_round_id") REFERENCES "publication_demo_rounds"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_demo_round_id_fkey" FOREIGN KEY ("demo_round_id") REFERENCES "publication_demo_rounds"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_case_id_base_edition_id_fkey" FOREIGN KEY ("case_id", "base_edition_id") REFERENCES "publication_editions"("case_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_editions" ADD CONSTRAINT "publication_editions_ended_by_fkey" FOREIGN KEY ("ended_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_command_receipts" ADD CONSTRAINT "publication_edition_command_receipts_replaced_edition_id_fkey" FOREIGN KEY ("replaced_edition_id") REFERENCES "publication_editions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_approvals" ADD CONSTRAINT "publication_edition_approvals_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "publication_editions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_approvals" ADD CONSTRAINT "publication_edition_approvals_edition_id_content_version_fkey" FOREIGN KEY ("edition_id", "content_version") REFERENCES "publication_edition_revisions"("edition_id", "content_version") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_approvals" ADD CONSTRAINT "publication_edition_approvals_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_approvals" ADD CONSTRAINT "publication_edition_approvals_authority_profile_id_fkey" FOREIGN KEY ("authority_profile_id") REFERENCES "authority_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_edition_approvals" ADD CONSTRAINT "publication_edition_approvals_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_audit_grants" ADD CONSTRAINT "publication_audit_grants_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "publication_demo_rounds"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_audit_grants" ADD CONSTRAINT "publication_audit_grants_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_audit_grants" ADD CONSTRAINT "publication_audit_grants_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "publication_audit_grants" ADD CONSTRAINT "publication_audit_grants_case_id_edition_id_fkey" FOREIGN KEY ("case_id", "edition_id") REFERENCES "publication_editions"("case_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE publication_demo_rounds ADD CONSTRAINT publication_demo_round_dates
    CHECK (ends_at > started_at AND ends_at - started_at <= interval '720 hours');

ALTER TABLE publication_editions DROP CONSTRAINT publication_editions_gate_0c,
    DROP CONSTRAINT publication_edition_version_shape;
ALTER TABLE publication_editions ADD CONSTRAINT publication_edition_version_shape CHECK ((
    edition_no > 0 AND current_content_version > 0 AND row_version >= current_content_version
    AND (
        (submitted_content_version IS NULL AND submitted_at IS NULL AND submitted_by IS NULL AND submitted_assignment_id IS NULL)
        OR (submitted_content_version = current_content_version AND submitted_at IS NOT NULL AND submitted_by IS NOT NULL AND submitted_assignment_id IS NOT NULL)
    )
    AND (
        (status = 'DRAFT' AND submitted_content_version IS NULL AND row_version = current_content_version)
        OR (status = 'PENDING_APPROVAL' AND submitted_content_version IS NOT NULL AND row_version = current_content_version + 1)
        OR (status = 'PUBLISHED' AND submitted_content_version IS NOT NULL AND row_version = current_content_version + 2)
        OR (status = 'WITHDRAWN' AND submitted_content_version IS NOT NULL AND row_version = current_content_version + 3)
        OR (status = 'DISCARDED' AND row_version = current_content_version + CASE WHEN submitted_content_version IS NULL THEN 1 ELSE 2 END)
    )
    AND (
        (base_edition_id IS NULL AND base_row_version IS NULL AND correction_reason IS NULL)
        OR (base_edition_id IS NOT NULL AND base_row_version > 0 AND correction_reason = 'CORRECT_DEMO_CONTENT')
    )
    AND (
        (status IN ('PUBLISHED', 'WITHDRAWN') AND demo_round_id IS NOT NULL AND published_at IS NOT NULL
            AND published_at >= submitted_at AND expires_at > published_at)
        OR (status NOT IN ('PUBLISHED', 'WITHDRAWN') AND published_at IS NULL AND expires_at IS NULL)
    )
    AND (
        (status = 'WITHDRAWN' AND ended_at >= published_at AND ended_by IS NOT NULL AND (
            (end_code = 'MANUAL_WITHDRAWAL' AND end_reason IN ('INCORRECT_DEMO_CONTENT', 'DEMO_ENDED'))
            OR (end_code IN ('REPLACED', 'VEHICLE_MISIDENTIFIED') AND end_reason IS NULL)
        ))
        OR (status = 'DISCARDED' AND ended_at IS NOT NULL AND ended_by IS NOT NULL AND end_code IS NULL
            AND end_reason IN ('SOURCE_OR_POLICY_CHANGED', 'SUBMITTER_INELIGIBLE', 'BASE_CHANGED', 'ABANDONED'))
        OR (status NOT IN ('WITHDRAWN', 'DISCARDED') AND ended_at IS NULL AND ended_by IS NULL AND end_code IS NULL AND end_reason IS NULL)
    )
) IS TRUE);

ALTER TABLE publication_edition_command_receipts ADD CONSTRAINT publication_edition_receipt_shape CHECK ((
    request_hash ~ '^[0-9a-f]{64}$' AND (
        (command = 'CREATE_PUBLICATION_EDITION' AND status = 'DRAFT' AND row_version = 1 AND content_version = 1)
        OR (command = 'EDIT_PUBLICATION_EDITION' AND status = 'DRAFT' AND row_version = content_version AND content_version > 1)
        OR (command = 'SUBMIT_PUBLICATION_EDITION' AND status = 'PENDING_APPROVAL' AND row_version = content_version + 1)
        OR (command = 'APPROVE_PUBLICATION_EDITION' AND status = 'PUBLISHED' AND row_version = content_version + 2)
        OR (command = 'WITHDRAW_PUBLICATION_EDITION' AND status = 'WITHDRAWN' AND row_version = content_version + 3)
        OR (command = 'DISCARD_PUBLICATION_EDITION' AND status = 'DISCARDED' AND row_version IN (content_version + 1, content_version + 2))
    )
    AND (
        (replaced_edition_id IS NULL AND replaced_row_version IS NULL)
        OR (command = 'APPROVE_PUBLICATION_EDITION' AND replaced_edition_id IS NOT NULL AND replaced_row_version > 0)
    )
) IS TRUE);

CREATE OR REPLACE FUNCTION check_publication_edition_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM violation_cases WHERE id = NEW.case_id FOR UPDATE;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'DRAFT' OR NEW.row_version <> 1 OR NEW.current_content_version <> 1 THEN
            RAISE EXCEPTION 'Publication edition must start at draft revision 1' USING ERRCODE = '23514';
        END IF;
        IF NEW.base_edition_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM publication_editions base WHERE base.id = NEW.base_edition_id
                AND base.case_id = NEW.case_id AND base.demo_round_id = NEW.demo_round_id
                AND base.edition_no < NEW.edition_no AND base.row_version = NEW.base_row_version
                AND base.status = 'PUBLISHED'
        ) THEN
            RAISE EXCEPTION 'Publication base must be the current edition of the same Case and round' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF (NEW.id, NEW.case_id, NEW.edition_no, NEW.purpose, NEW.demo_round_id,
        NEW.base_edition_id, NEW.base_row_version, NEW.correction_reason)
       IS DISTINCT FROM
       (OLD.id, OLD.case_id, OLD.edition_no, OLD.purpose, OLD.demo_round_id,
        OLD.base_edition_id, OLD.base_row_version, OLD.correction_reason)
       OR NEW.row_version <> OLD.row_version + 1
       OR NOT (
           (OLD.status = 'DRAFT' AND NEW.status IN ('DRAFT', 'PENDING_APPROVAL', 'DISCARDED'))
           OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('PUBLISHED', 'DISCARDED'))
           OR (OLD.status = 'PUBLISHED' AND NEW.status = 'WITHDRAWN')
       )
       OR NEW.current_content_version <> OLD.current_content_version + (CASE WHEN NEW.status = 'DRAFT' THEN 1 ELSE 0 END)
       OR (OLD.status <> 'DRAFT' AND
           (NEW.submitted_content_version, NEW.submitted_at, NEW.submitted_by, NEW.submitted_assignment_id)
           IS DISTINCT FROM
           (OLD.submitted_content_version, OLD.submitted_at, OLD.submitted_by, OLD.submitted_assignment_id))
       OR (OLD.status = 'PUBLISHED' AND (NEW.published_at, NEW.expires_at) IS DISTINCT FROM (OLD.published_at, OLD.expires_at))
    THEN
        RAISE EXCEPTION 'Invalid Publication lifecycle change' USING ERRCODE = '23514';
    END IF;

    IF OLD.status = 'DRAFT' AND NEW.status = 'PENDING_APPROVAL' AND NOT EXISTS (
        SELECT 1 FROM case_assignments a WHERE a.id = NEW.submitted_assignment_id AND a.case_id = NEW.case_id
            AND a.duty = 'PROCESSOR' AND a.ended_at IS NULL AND a.assigned_to = NEW.submitted_by
    ) THEN
        RAISE EXCEPTION 'Submission must pin the open Processor assignment' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION check_publication_case_slot() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    target_case uuid;
BEGIN
    target_case := CASE WHEN TG_TABLE_NAME = 'violation_cases' THEN (to_jsonb(NEW)->>'id')::uuid
        ELSE (to_jsonb(NEW)->>'case_id')::uuid END;
    IF EXISTS (
        SELECT 1 FROM violation_cases c JOIN publication_editions e ON e.case_id = c.id
        WHERE c.id = target_case AND c.status = 'CLOSED_NO_PENALTY' AND e.status = 'PUBLISHED'
    ) THEN
        RAISE EXCEPTION 'Closed Case cannot retain a published edition' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER publication_case_close_requires_withdrawal
AFTER UPDATE ON violation_cases DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.status = 'CLOSED_NO_PENALTY')
EXECUTE FUNCTION check_publication_case_slot();

CREATE CONSTRAINT TRIGGER publication_slot_requires_open_case
AFTER INSERT OR UPDATE ON publication_editions DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.status = 'PUBLISHED')
EXECUTE FUNCTION check_publication_case_slot();

CREATE FUNCTION check_publication_edition_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    target_edition uuid;
BEGIN
    target_edition := CASE WHEN TG_TABLE_NAME = 'publication_editions' THEN (to_jsonb(NEW)->>'id')::uuid
        ELSE (to_jsonb(NEW)->>'edition_id')::uuid END;
    IF NOT EXISTS (
        SELECT 1 FROM publication_editions e
        JOIN publication_demo_rounds demo ON demo.id = e.demo_round_id
        JOIN publication_edition_revisions r ON r.edition_id = e.id AND r.content_version = e.submitted_content_version
        JOIN publication_fixture_bindings b ON b.event_id = r.fixture_event_id AND b.demo_round_id = demo.id
        JOIN publication_edition_approvals a ON a.edition_id = e.id AND a.content_version = r.content_version
        WHERE e.id = target_edition AND e.status IN ('PUBLISHED', 'WITHDRAWN') AND e.expires_at = demo.ends_at
            AND e.published_at >= demo.started_at AND a.approved_at = e.published_at AND a.approved_by <> e.submitted_by
            AND a.policy_version = r.policy_version AND a.preview_digest = r.preview_digest
            AND (e.base_edition_id IS NULL OR EXISTS (
                SELECT 1 FROM publication_editions base WHERE base.id = e.base_edition_id
                    AND base.end_code = 'REPLACED' AND base.row_version = e.base_row_version + 1
                    AND base.ended_at = e.published_at
            ))
            AND (e.end_code IS DISTINCT FROM 'REPLACED' OR EXISTS (
                SELECT 1 FROM publication_editions next WHERE next.base_edition_id = e.id
                    AND next.status IN ('PUBLISHED', 'WITHDRAWN') AND next.published_at = e.ended_at
            ))
    ) THEN
        RAISE EXCEPTION 'Publication must retain its matching approved revision and demo round' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER publication_edition_requires_approval
AFTER INSERT OR UPDATE ON publication_editions DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.status IN ('PUBLISHED', 'WITHDRAWN'))
EXECUTE FUNCTION check_publication_edition_approval();

CREATE CONSTRAINT TRIGGER publication_approval_requires_matching_edition
AFTER INSERT ON publication_edition_approvals DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_publication_edition_approval();

CREATE TRIGGER publication_demo_rounds_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON publication_demo_rounds
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE TRIGGER publication_edition_approvals_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON publication_edition_approvals
FOR EACH STATEMENT EXECUTE FUNCTION protect_publication_history();

CREATE VIEW publication_audit_metadata WITH (security_barrier = true) AS
SELECT a.id, a.occurred_at, a.actor_user_id, a.effective_role_code, a.org_unit_id,
       e.demo_round_id, e.case_id, e.id AS edition_id, a.action, a.old_version, a.new_version,
       CASE WHEN a.after_json->>'contentVersion' ~ '^[1-9][0-9]{0,9}$' THEN a.after_json->>'contentVersion' END AS content_version,
       CASE WHEN a.after_json->>'policyVersion' = '8D-2-DEMO-1' THEN a.after_json->>'policyVersion' END AS policy_version,
       CASE WHEN a.after_json->>'authorityProfileId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            THEN a.after_json->>'authorityProfileId' END AS authority_profile_id,
       CASE WHEN a.after_json->>'reasonCode' IN (
           'CORRECT_DEMO_CONTENT', 'INCORRECT_DEMO_CONTENT', 'DEMO_ENDED', 'REPLACED', 'VEHICLE_MISIDENTIFIED',
           'SOURCE_OR_POLICY_CHANGED', 'SUBMITTER_INELIGIBLE', 'BASE_CHANGED', 'ABANDONED'
       ) THEN a.after_json->>'reasonCode' END AS reason_code,
       CASE WHEN a.request_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN a.request_id END AS request_id
FROM audit_logs a
JOIN publication_editions e ON e.id = a.entity_id
JOIN violation_cases c ON c.id = e.case_id AND c.org_unit_id = a.org_unit_id
JOIN publication_demo_rounds round ON round.id = e.demo_round_id
WHERE a.entity_type = 'PublicationEdition' AND session_user = 'qlpn_8d2_audit'
AND statement_timestamp() >= round.started_at AND statement_timestamp() < round.ends_at + interval '24 hours'
AND a.action IN (
    'CREATE_PUBLICATION_EDITION', 'EDIT_PUBLICATION_EDITION', 'SUBMIT_PUBLICATION_EDITION',
    'APPROVE_PUBLICATION_EDITION', 'REPLACE_PUBLICATION_EDITION', 'WITHDRAW_PUBLICATION_EDITION',
    'DISCARD_PUBLICATION_EDITION', 'WITHDRAW_PUBLICATION_ON_CLOSE'
)
AND EXISTS (
    SELECT 1 FROM publication_audit_grants g
    WHERE g.round_id = e.demo_round_id AND g.org_unit_id = a.org_unit_id AND g.case_id = e.case_id
        AND (g.edition_id IS NULL OR g.edition_id = e.id)
);

REVOKE ALL ON publication_audit_metadata FROM PUBLIC;

COMMIT;

-- ----------------------------------------------------------------------------
-- [12/23] Migration: 20261123010000_publication_revision_policy
-- ----------------------------------------------------------------------------
BEGIN;

DO $$
BEGIN
    IF current_database() <> 'quanlyphatnguoi_8d2_demo' OR current_user <> 'qlpn_8d2_app'
        OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
        OR inet_server_port() IS DISTINCT FROM 55432 THEN
        RAISE EXCEPTION 'Publication policy migration requires the verified 8d2-demo database';
    END IF;
END;
$$;

ALTER TABLE publication_edition_revisions
    DROP CONSTRAINT publication_edition_revision_shape,
    ADD CONSTRAINT publication_edition_revision_shape CHECK (
        content_version > 0 AND source_revision > 0 AND schema_version = 1
        AND policy_version IN ('8D-2A-PROPOSED-1', '8D-2-DEMO-1')
        AND source_fingerprint ~ '^[0-9a-f]{64}$' AND preview_digest ~ '^[0-9a-f]{64}$'
        AND jsonb_typeof(payload) = 'object'
        AND payload ?& ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus']
        AND payload - ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus'] = '{}'::jsonb
        AND (payload->>'vehicleType' IN ('CAR', 'MOTORCYCLE', 'OTHER')) IS TRUE
        AND (payload->>'demoPlate' ~ '^DEMO-[0-9]{6}$') IS TRUE
        AND (payload->>'violationDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            AND pg_input_is_valid(payload->>'violationDate', 'date')) IS TRUE
        AND (payload->>'demoArea' IN ('DEMO_AREA_A', 'DEMO_AREA_B')) IS TRUE
        AND (payload->>'behaviorGroup' IN ('SIGNAL', 'LANE', 'SPEED')) IS TRUE
        AND (payload->>'demoStatus' = 'NOTICE_RECORDED') IS TRUE
    );

COMMIT;

-- ----------------------------------------------------------------------------
-- [13/23] Migration: 20261123020000_internal_proceeding_drafts
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

CREATE TYPE "draft_basis_status" AS ENUM ('UNVERIFIED');

CREATE TABLE "procedure_draft_revisions" (
    "record_id" UUID NOT NULL REFERENCES "proceeding_records"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "case_version" INTEGER NOT NULL CHECK ("case_version" > 0),
    "content" VARCHAR(2000) NOT NULL CHECK (length(btrim("content")) > 0),
    "work_details" VARCHAR(800),
    "notes" VARCHAR(800),
    "basis_source" VARCHAR(300),
    "basis_status" "draft_basis_status",
    "evidence_count" INTEGER NOT NULL CHECK ("evidence_count" BETWEEN 0 AND 8),
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "saved_by" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_revisions_pkey" PRIMARY KEY ("record_id", "revision"),
    CONSTRAINT "procedure_draft_basis_shape" CHECK (
        ("basis_source" IS NULL AND "basis_status" IS NULL)
        OR ("basis_source" IS NOT NULL AND length(btrim("basis_source")) > 0 AND "basis_status" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "procedure_draft_revisions_record_id_case_version_key"
    ON "procedure_draft_revisions"("record_id", "case_version");

CREATE TABLE "procedure_draft_evidence" (
    "record_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "evidence_id" UUID NOT NULL REFERENCES "evidence_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_evidence_pkey" PRIMARY KEY ("record_id", "revision", "evidence_id"),
    CONSTRAINT "procedure_draft_evidence_record_id_revision_fkey"
        FOREIGN KEY ("record_id", "revision") REFERENCES "procedure_draft_revisions"("record_id", "revision")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "procedure_draft_evidence_evidence_id_idx" ON "procedure_draft_evidence"("evidence_id");

CREATE FUNCTION "check_procedure_draft_revision"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "proceeding_records" p JOIN "violation_cases" c ON c.id = p.case_id
        WHERE p.id = NEW.record_id AND p.kind = 'PROCEDURE_DRAFT'
          AND c.status = 'UNDER_RESOLUTION' AND c.version = NEW.case_version
    ) OR NEW.revision <> COALESCE((
        SELECT max(r.revision) FROM "procedure_draft_revisions" r WHERE r.record_id = NEW.record_id
    ), 0) + 1 THEN
        RAISE EXCEPTION 'invalid internal procedure draft revision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_revision_check"
BEFORE INSERT ON "procedure_draft_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_revision"();

CREATE FUNCTION "check_procedure_draft_evidence"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM "proceeding_records" p
        JOIN "violation_cases" c ON c.id = p.case_id
        JOIN "verifications" v ON v.event_id = c.event_id AND v.revision = c.verification_revision
        JOIN "evidence_files" e ON e.event_id = c.event_id AND e.revision <= v.evidence_revision
        WHERE p.id = NEW.record_id AND e.id = NEW.evidence_id
    ) THEN
        RAISE EXCEPTION 'draft evidence must belong to the verified case' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_evidence_scope_check"
BEFORE INSERT ON "procedure_draft_evidence"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_evidence"();

-- Freeze the complete set of links at commit while allowing nested inserts in the same transaction.
CREATE FUNCTION "check_procedure_draft_link_count"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF (
        SELECT count(*) FROM "procedure_draft_evidence" e
        WHERE e.record_id = NEW.record_id AND e.revision = NEW.revision
    ) <> (
        SELECT r.evidence_count FROM "procedure_draft_revisions" r
        WHERE r.record_id = NEW.record_id AND r.revision = NEW.revision
    ) THEN
        RAISE EXCEPTION 'incomplete or changed draft evidence snapshot' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "procedure_draft_revision_links_check"
AFTER INSERT ON "procedure_draft_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_link_count"();

CREATE CONSTRAINT TRIGGER "procedure_draft_evidence_links_check"
AFTER INSERT ON "procedure_draft_evidence" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_link_count"();

CREATE TRIGGER "procedure_draft_revisions_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_revisions"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

CREATE TRIGGER "procedure_draft_evidence_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_evidence"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [14/23] Migration: 20261128000000_internal_decision_drafts
-- ----------------------------------------------------------------------------
BEGIN;

-- CreateEnum
CREATE TYPE "sanction_decision_command" AS ENUM ('CREATE_DECISION_DRAFT', 'EDIT_DECISION_DRAFT', 'SUBMIT_DECISION_DRAFT', 'WITHDRAW_DECISION_DRAFT');

-- AlterEnum
ALTER TYPE "sanction_decision_status" ADD VALUE 'WITHDRAWN';

-- AlterTable
ALTER TABLE "sanction_decisions" ADD COLUMN     "current_revision" INTEGER,
ADD COLUMN     "submitted_at" TIMESTAMPTZ(3),
ADD COLUMN     "submitted_by" UUID,
ADD COLUMN     "submitted_revision" INTEGER,
ADD COLUMN     "withdrawal_reason" VARCHAR(500),
ADD COLUMN     "withdrawn_at" TIMESTAMPTZ(3),
ADD COLUMN     "withdrawn_by" UUID;

-- CreateTable
CREATE TABLE "sanction_decision_revisions" (
    "decision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "content" VARCHAR(2000) NOT NULL,
    "notes" VARCHAR(800),
    "proceeding_record_id" UUID,
    "proceeding_revision" INTEGER,
    "evidence_count" INTEGER NOT NULL,
    "saved_by" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sanction_decision_revisions_pkey" PRIMARY KEY ("decision_id","revision")
);

-- CreateTable
CREATE TABLE "sanction_decision_evidence" (
    "decision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "evidence_id" UUID NOT NULL,

    CONSTRAINT "sanction_decision_evidence_pkey" PRIMARY KEY ("decision_id","revision","evidence_id")
);

-- CreateTable
CREATE TABLE "sanction_decision_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "sanction_decision_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "decision_id" UUID NOT NULL,
    "status" "sanction_decision_status" NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "case_version" INTEGER NOT NULL,

    CONSTRAINT "sanction_decision_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE INDEX "sanction_decision_evidence_evidence_id_idx" ON "sanction_decision_evidence"("evidence_id");

-- CreateIndex
CREATE INDEX "sanction_decision_receipts_decision_id_idx" ON "sanction_decision_receipts"("decision_id");

-- CreateIndex
CREATE UNIQUE INDEX "sanction_decisions_one_active_draft" ON "sanction_decisions"("case_id") WHERE ((current_revision IS NOT NULL) AND (withdrawn_at IS NULL));

-- AddForeignKey
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decisions_id_current_revision_fkey" FOREIGN KEY ("id", "current_revision") REFERENCES "sanction_decision_revisions"("decision_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decisions_id_submitted_revision_fkey" FOREIGN KEY ("id", "submitted_revision") REFERENCES "sanction_decision_revisions"("decision_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decisions_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decisions_withdrawn_by_fkey" FOREIGN KEY ("withdrawn_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_revisions" ADD CONSTRAINT "sanction_decision_revisions_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "sanction_decisions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_revisions" ADD CONSTRAINT "sanction_decision_revisions_proceeding_record_id_proceedin_fkey" FOREIGN KEY ("proceeding_record_id", "proceeding_revision") REFERENCES "procedure_draft_revisions"("record_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_revisions" ADD CONSTRAINT "sanction_decision_revisions_saved_by_fkey" FOREIGN KEY ("saved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_evidence" ADD CONSTRAINT "sanction_decision_evidence_decision_id_revision_fkey" FOREIGN KEY ("decision_id", "revision") REFERENCES "sanction_decision_revisions"("decision_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_evidence" ADD CONSTRAINT "sanction_decision_evidence_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "evidence_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_receipts" ADD CONSTRAINT "sanction_decision_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_receipts" ADD CONSTRAINT "sanction_decision_receipts_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "sanction_decisions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sanction_decision_receipts" ADD CONSTRAINT "sanction_decision_receipts_decision_id_revision_fkey" FOREIGN KEY ("decision_id", "revision") REFERENCES "sanction_decision_revisions"("decision_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sanction_decisions" ADD CONSTRAINT "sanction_decision_draft_shape" CHECK (
    (submitted_revision IS NULL AND submitted_by IS NULL AND submitted_at IS NULL
        OR submitted_revision IS NOT NULL AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL
           AND current_revision IS NOT NULL AND submitted_revision = current_revision)
    AND
    (status::text = 'WITHDRAWN' AND current_revision IS NOT NULL AND withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL
        AND withdrawal_reason IS NOT NULL AND length(btrim(withdrawal_reason)) > 0
     OR status::text <> 'WITHDRAWN' AND withdrawn_at IS NULL AND withdrawn_by IS NULL AND withdrawal_reason IS NULL)
    AND
    (current_revision IS NULL AND submitted_revision IS NULL
     OR current_revision IS NOT NULL AND current_revision > 0
        AND (status::text = 'DRAFT' AND submitted_revision IS NULL
             OR status::text = 'PENDING_APPROVAL' AND submitted_revision IS NOT NULL
             OR status::text = 'WITHDRAWN'))
);

ALTER TABLE "sanction_decision_revisions" ADD CONSTRAINT "sanction_decision_revision_shape" CHECK (
    revision > 0 AND length(btrim(content)) > 0 AND evidence_count BETWEEN 0 AND 8
    AND (proceeding_record_id IS NULL) = (proceeding_revision IS NULL)
);

CREATE FUNCTION "check_sanction_decision_lifecycle"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.current_revision IS NULL OR
           (NEW.status::text = 'DRAFT' AND NEW.current_revision = 1 AND NEW.version = 1) THEN
            RETURN NEW;
        END IF;
    ELSIF OLD.current_revision IS NULL AND NEW.current_revision IS NULL THEN
        RETURN NEW;
    ELSIF NEW.id = OLD.id AND NEW.case_id = OLD.case_id AND NEW.source_type = OLD.source_type
        AND NEW.created_at = OLD.created_at AND NEW.version = OLD.version + 1 THEN
        IF OLD.status::text = 'DRAFT' THEN
            IF (NEW.status::text = 'DRAFT' AND NEW.current_revision = OLD.current_revision + 1)
            OR (NEW.status::text = 'PENDING_APPROVAL' AND NEW.current_revision = OLD.current_revision)
            OR (NEW.status::text = 'WITHDRAWN' AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision IS NULL) THEN
                RETURN NEW;
            END IF;
        ELSIF OLD.status::text = 'PENDING_APPROVAL' AND NEW.status::text = 'WITHDRAWN'
            AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision = OLD.submitted_revision
            AND NEW.submitted_by = OLD.submitted_by AND NEW.submitted_at = OLD.submitted_at THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'invalid internal decision draft lifecycle' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "sanction_decision_draft_lifecycle"
BEFORE INSERT OR UPDATE ON "sanction_decisions"
FOR EACH ROW EXECUTE FUNCTION "check_sanction_decision_lifecycle"();

CREATE FUNCTION "check_sanction_decision_revision"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    draft "sanction_decisions"%ROWTYPE;
BEGIN
    SELECT * INTO draft FROM "sanction_decisions" WHERE id = NEW.decision_id FOR UPDATE;
    IF NOT FOUND OR draft.status::text <> 'DRAFT' OR draft.current_revision IS DISTINCT FROM NEW.revision
       OR NEW.revision <> COALESCE((
           SELECT max(r.revision) FROM "sanction_decision_revisions" r WHERE r.decision_id = NEW.decision_id
       ), 0) + 1 OR (NEW.proceeding_record_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM "proceeding_records" p WHERE p.id = NEW.proceeding_record_id AND p.case_id = draft.case_id
       )) THEN
        RAISE EXCEPTION 'invalid internal decision revision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "sanction_decision_revision_check"
BEFORE INSERT ON "sanction_decision_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_sanction_decision_revision"();

CREATE FUNCTION "check_sanction_decision_evidence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "sanction_decisions" d
        JOIN "violation_cases" c ON c.id = d.case_id
        JOIN "verifications" v ON v.event_id = c.event_id AND v.revision = c.verification_revision
        JOIN "evidence_files" e ON e.id = NEW.evidence_id AND e.event_id = c.event_id AND e.revision <= v.evidence_revision
        WHERE d.id = NEW.decision_id
    ) THEN
        RAISE EXCEPTION 'decision evidence outside the verification snapshot' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "sanction_decision_evidence_scope_check"
BEFORE INSERT ON "sanction_decision_evidence"
FOR EACH ROW EXECUTE FUNCTION "check_sanction_decision_evidence"();

CREATE FUNCTION "check_sanction_decision_evidence_count"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (SELECT r.evidence_count FROM "sanction_decision_revisions" r
        WHERE r.decision_id = NEW.decision_id AND r.revision = NEW.revision) IS DISTINCT FROM (
        SELECT count(*)::integer FROM "sanction_decision_evidence" e
        WHERE e.decision_id = NEW.decision_id AND e.revision = NEW.revision
    ) THEN
        RAISE EXCEPTION 'decision revision evidence set is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "sanction_decision_revision_links_check"
AFTER INSERT ON "sanction_decision_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_sanction_decision_evidence_count"();

CREATE CONSTRAINT TRIGGER "sanction_decision_evidence_links_check"
AFTER INSERT ON "sanction_decision_evidence" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_sanction_decision_evidence_count"();

CREATE TRIGGER "sanction_decision_revisions_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "sanction_decision_revisions"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

CREATE TRIGGER "sanction_decision_evidence_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "sanction_decision_evidence"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

CREATE TRIGGER "sanction_decision_receipts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "sanction_decision_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [15/23] Migration: 20261128010000_legal_catalog
-- ----------------------------------------------------------------------------
BEGIN;

-- CreateEnum
CREATE TYPE "legal_rule_status" AS ENUM ('PENDING_REVIEW');

-- CreateEnum
CREATE TYPE "legal_review_outcome" AS ENUM ('REVIEWED_INTERNAL', 'NEEDS_CHANGES');

-- CreateEnum
CREATE TYPE "penalty_rule_command" AS ENUM ('CREATE', 'EDIT', 'REVIEW', 'ARCHIVE');

-- CreateTable
CREATE TABLE "penalty_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_unit_id" UUID NOT NULL,
    "review_status" "legal_rule_status" NOT NULL DEFAULT 'PENDING_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "archive_reason" VARCHAR(500),
    "replacement_id" UUID,

    CONSTRAINT "penalty_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "penalty_rules_versions" CHECK ("current_revision" >= 1 AND "version" >= "current_revision"),
    CONSTRAINT "penalty_rules_archive_shape" CHECK (
        ("archived_at" IS NULL AND "archived_by" IS NULL AND "archive_reason" IS NULL AND "replacement_id" IS NULL)
        OR ("archived_at" IS NOT NULL AND "archived_by" IS NOT NULL AND "archive_reason" IS NOT NULL
            AND btrim("archive_reason") <> '' AND "replacement_id" IS DISTINCT FROM "id")
    )
);

-- CreateTable
CREATE TABLE "penalty_rule_revisions" (
    "rule_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "document_code" VARCHAR(120) NOT NULL,
    "citation" VARCHAR(240) NOT NULL,
    "source_url" VARCHAR(500) NOT NULL,
    "notes" VARCHAR(800),
    "reason" VARCHAR(500) NOT NULL,
    "saved_by" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "penalty_rule_revisions_pkey" PRIMARY KEY ("rule_id","revision")
);

-- CreateTable
CREATE TABLE "penalty_rule_reviews" (
    "rule_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "outcome" "legal_review_outcome" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "reviewed_by" UUID NOT NULL,
    "reviewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "penalty_rule_reviews_pkey" PRIMARY KEY ("rule_id","revision")
);

-- CreateTable
CREATE TABLE "penalty_rule_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "penalty_rule_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "rule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "penalty_rule_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE INDEX "penalty_rules_org_unit_id_created_at_id_idx" ON "penalty_rules"("org_unit_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "penalty_rules_org_unit_id_id_key" ON "penalty_rules"("org_unit_id", "id");

-- CreateIndex
CREATE INDEX "penalty_rule_revisions_rule_id_saved_by_idx" ON "penalty_rule_revisions"("rule_id", "saved_by");

-- CreateIndex
CREATE INDEX "penalty_rule_receipts_rule_id_idx" ON "penalty_rule_receipts"("rule_id");

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_archived_by_fkey" FOREIGN KEY ("archived_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_id_current_revision_fkey" FOREIGN KEY ("id", "current_revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_org_unit_id_replacement_id_fkey" FOREIGN KEY ("org_unit_id", "replacement_id") REFERENCES "penalty_rules"("org_unit_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_revisions" ADD CONSTRAINT "penalty_rule_revisions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "penalty_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_revisions" ADD CONSTRAINT "penalty_rule_revisions_saved_by_fkey" FOREIGN KEY ("saved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_reviews" ADD CONSTRAINT "penalty_rule_reviews_rule_id_revision_fkey" FOREIGN KEY ("rule_id", "revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_reviews" ADD CONSTRAINT "penalty_rule_reviews_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "penalty_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_rule_id_revision_fkey" FOREIGN KEY ("rule_id", "revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION guard_penalty_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'legal catalog entries cannot be deleted' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.version <> 1 OR NEW.current_revision <> 1 OR NEW.archived_at IS NOT NULL THEN
            RAISE EXCEPTION 'legal catalog entries start open at revision 1' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.archived_at IS NOT NULL OR NEW.id <> OLD.id OR NEW.org_unit_id <> OLD.org_unit_id
        OR NEW.created_at <> OLD.created_at OR NEW.created_by <> OLD.created_by
        OR NEW.version <> OLD.version + 1
        OR NEW.current_revision NOT IN (OLD.current_revision, OLD.current_revision + 1)
        OR (NEW.archived_at IS NOT NULL AND NEW.current_revision <> OLD.current_revision) THEN
        RAISE EXCEPTION 'invalid legal catalog change' USING ERRCODE = '23514';
    END IF;
    -- An edge is added once, from the row being archived to a still-open row.
    -- The target lock prevents two concurrent archives from creating a cycle.
    IF NEW.replacement_id IS NOT NULL THEN
        PERFORM id FROM penalty_rules WHERE id = NEW.replacement_id AND org_unit_id = NEW.org_unit_id
            AND archived_at IS NULL AND id <> NEW.id FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'replacement must be open in the same unit' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER penalty_rules_guard BEFORE INSERT OR UPDATE OR DELETE ON penalty_rules
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule();

CREATE FUNCTION guard_penalty_rule_history_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    entry penalty_rules%ROWTYPE;
BEGIN
    SELECT * INTO entry FROM penalty_rules WHERE id = NEW.rule_id FOR UPDATE;
    IF NOT FOUND OR entry.archived_at IS NOT NULL OR NEW.revision <> entry.current_revision THEN
        RAISE EXCEPTION 'history requires the current revision of an open legal catalog entry' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'penalty_rule_reviews' THEN
        IF entry.created_by = NEW.reviewed_by OR EXISTS (
            SELECT 1 FROM penalty_rule_revisions WHERE rule_id = NEW.rule_id AND saved_by = NEW.reviewed_by
        ) THEN
            RAISE EXCEPTION 'legal catalog contributors cannot review their own entries' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER penalty_rule_revisions_guard BEFORE INSERT ON penalty_rule_revisions
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule_history_insert();
CREATE TRIGGER penalty_rule_reviews_guard BEFORE INSERT ON penalty_rule_reviews
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule_history_insert();

CREATE FUNCTION reject_penalty_rule_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'legal catalog history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER penalty_rule_revisions_append_only BEFORE UPDATE OR DELETE ON penalty_rule_revisions
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_reviews_append_only BEFORE UPDATE OR DELETE ON penalty_rule_reviews
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_receipts_append_only BEFORE UPDATE OR DELETE ON penalty_rule_receipts
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();

CREATE TRIGGER penalty_rules_no_truncate BEFORE TRUNCATE ON penalty_rules
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_revisions_no_truncate BEFORE TRUNCATE ON penalty_rule_revisions
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_reviews_no_truncate BEFORE TRUNCATE ON penalty_rule_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_receipts_no_truncate BEFORE TRUNCATE ON penalty_rule_receipts
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();

COMMIT;

-- ----------------------------------------------------------------------------
-- [16/23] Migration: 20261128020000_legal_review_lifecycle
-- ----------------------------------------------------------------------------
BEGIN;

CREATE TABLE public.legal_review_deployment (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    deployment_id uuid NOT NULL UNIQUE,
    activation_key text NOT NULL CHECK (length(activation_key) BETWEEN 40 AND 128)
);

CREATE TABLE public.legal_review_operators (
    login_role text PRIMARY KEY,
    operator_ref text NOT NULL UNIQUE,
    user_id uuid,
    org_unit_id uuid NOT NULL
);

CREATE TABLE public.legal_review_approvals (
    id uuid PRIMARY KEY,
    deployment_id uuid NOT NULL,
    user_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    approver_id uuid NOT NULL,
    operator_ref text NOT NULL,
    reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
    approved_at timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TABLE public.legal_review_authorizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_id uuid NOT NULL UNIQUE REFERENCES public.legal_review_approvals(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    deployment_id uuid NOT NULL,
    user_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    approver_id uuid NOT NULL,
    grant_id uuid NOT NULL UNIQUE,
    operator_ref text NOT NULL,
    reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
    granted_at timestamptz(3) NOT NULL DEFAULT now(),
    ended_at timestamptz(3),
    ended_by text,
    end_reason varchar(500),
    end_cause text,
    CHECK (
        (ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL AND end_cause IS NULL)
        OR (ended_at IS NOT NULL AND ended_at >= granted_at AND ended_by IS NOT NULL
            AND end_reason IS NOT NULL AND btrim(end_reason) <> '' AND end_cause IS NOT NULL
            AND end_cause IN ('REVOKED', 'APPROVER_CHANGED', 'UNIT_CHANGED', 'LOCKED', 'DISABLED', 'UNIT_DISABLED'))
    )
);

CREATE UNIQUE INDEX legal_review_one_open_per_account_unit
    ON public.legal_review_authorizations(user_id, org_unit_id) WHERE ended_at IS NULL;
CREATE INDEX legal_review_authorizations_org_unit_id_user_id_idx
    ON public.legal_review_authorizations(org_unit_id, user_id);
CREATE INDEX legal_review_authorizations_approver_id_idx ON public.legal_review_authorizations(approver_id);

ALTER TABLE public.penalty_rule_receipts ADD COLUMN review_authorization_id uuid
    REFERENCES public.legal_review_authorizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.penalty_rule_receipts ADD CONSTRAINT legal_review_receipt_command
    CHECK (review_authorization_id IS NULL OR command = 'REVIEW');
CREATE INDEX penalty_rule_receipts_review_authorization_id_idx
    ON public.penalty_rule_receipts(review_authorization_id);

CREATE FUNCTION public.legal_review_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    RAISE EXCEPTION 'LEGAL_REVIEW_HISTORY_IMMUTABLE' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER legal_review_approval_history BEFORE UPDATE OR DELETE OR TRUNCATE ON public.legal_review_approvals
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();
CREATE TRIGGER legal_review_authorization_history BEFORE DELETE OR TRUNCATE ON public.legal_review_authorizations
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();

CREATE FUNCTION public.legal_review_guard_history() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
       OR (to_jsonb(NEW) - ARRAY['ended_at','ended_by','end_reason','end_cause'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['ended_at','ended_by','end_reason','end_cause']) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_HISTORY_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER legal_review_authorization_end_once BEFORE UPDATE ON public.legal_review_authorizations
    FOR EACH ROW EXECUTE FUNCTION public.legal_review_guard_history();

-- These checks serialize against issuance through the same user and unit rows.
-- A READ COMMITTED snapshot after a lock wait must be able to see a new grant.
CREATE FUNCTION public.legal_review_require_read_committed() RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REQUIRES_READ_COMMITTED' USING ERRCODE = '25000';
    END IF;
END;
$$;

CREATE FUNCTION public.legal_review_guard_binding() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    has_open boolean;
BEGIN
    PERFORM public.legal_review_require_read_committed();
    CASE TG_TABLE_NAME
    WHEN 'users' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.user_id = OLD.id) INTO has_open;
    WHEN 'org_units' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.org_unit_id = OLD.id) INTO has_open;
    WHEN 'user_roles' THEN
        -- Direct DML already holds the role row. Fail rather than wait in the
        -- opposite order to a Case operation or to the maintenance writer.
        PERFORM 1 FROM public.users WHERE id = OLD.user_id FOR NO KEY UPDATE NOWAIT;
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.approver_id = OLD.id) INTO has_open;
    WHEN 'user_permissions' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.grant_id = OLD.id) INTO has_open;
    ELSE
        RAISE EXCEPTION 'LEGAL_REVIEW_UNEXPECTED_TRIGGER';
    END CASE;
    IF has_open THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REVOKE_REQUIRED' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER legal_review_user_binding BEFORE UPDATE OF org_unit_id, active, locked_at, password_hash ON public.users
    FOR EACH ROW WHEN (OLD.org_unit_id IS DISTINCT FROM NEW.org_unit_id OR (OLD.active AND NOT NEW.active)
        OR (OLD.locked_at IS NULL AND NEW.locked_at IS NOT NULL) OR OLD.password_hash IS DISTINCT FROM NEW.password_hash)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_unit_binding BEFORE UPDATE OF active ON public.org_units
    FOR EACH ROW WHEN (OLD.active AND NOT NEW.active) EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_approver_change BEFORE UPDATE ON public.user_roles
    FOR EACH ROW WHEN (OLD.role_code = 'APPROVER' AND OLD IS DISTINCT FROM NEW)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_approver_delete BEFORE DELETE ON public.user_roles
    FOR EACH ROW WHEN (OLD.role_code = 'APPROVER') EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_grant_change BEFORE UPDATE ON public.user_permissions
    FOR EACH ROW WHEN (OLD.permission_code = 'LEGAL_REVIEW' AND OLD IS DISTINCT FROM NEW)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_grant_delete BEFORE DELETE ON public.user_permissions
    FOR EACH ROW WHEN (OLD.permission_code = 'LEGAL_REVIEW') EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_roles_no_truncate BEFORE TRUNCATE ON public.user_roles
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();
CREATE TRIGGER legal_review_grants_no_truncate BEFORE TRUNCATE ON public.user_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();

CREATE FUNCTION public.legal_review_qa_target() RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog AS $$
    SELECT coalesce(host(inet_server_addr()) = '127.0.0.1' AND inet_server_port() = 55441
        AND current_database() = 'quanlyphatnguoi_legal_lifecycle_qa', false)
$$;

CREATE FUNCTION public.legal_review_operator(p_deployment uuid)
RETURNS public.legal_review_operators LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    PERFORM public.legal_review_require_read_committed();
    IF NOT public.legal_review_qa_target() OR NOT EXISTS (
        SELECT 1 FROM public.legal_review_deployment WHERE singleton AND deployment_id = p_deployment
    ) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_WRONG_TARGET' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO operator_row FROM public.legal_review_operators WHERE login_role = session_user;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_OPERATOR_REQUIRED' USING ERRCODE = '42501'; END IF;
    RETURN operator_row;
END;
$$;

CREATE FUNCTION public.legal_review_issue(
    p_deployment uuid, p_approval uuid, p_user uuid, p_unit uuid, p_approver uuid, p_reason text,
    p_dry_run boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    account public.users;
    permission_entry public.legal_review_authorizations;
    grant_id uuid;
    issued_at timestamptz(3);
    session_count integer;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF p_user IS NULL OR p_unit IS DISTINCT FROM operator_row.org_unit_id OR operator_row.user_id = p_user THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
    END IF;
    IF p_dry_run IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.legal_review_approvals a WHERE a.id = p_approval AND a.deployment_id = p_deployment
            AND a.user_id = p_user AND a.org_unit_id = p_unit AND a.approver_id = p_approver
            AND a.operator_ref = operator_row.operator_ref AND a.reason = p_reason
    ) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_APPROVAL_MISMATCH' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO account FROM public.users WHERE id = p_user FOR NO KEY UPDATE;
    SELECT * INTO permission_entry FROM public.legal_review_authorizations WHERE approval_id = p_approval;
    IF FOUND THEN
        RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', true);
    END IF;
    PERFORM 1 FROM public.org_units WHERE id = p_unit AND active AND source_type = 'SIMULATED' FOR SHARE;
    IF NOT FOUND OR account.id IS NULL OR account.org_unit_id <> p_unit OR NOT account.active
       OR account.locked_at IS NOT NULL OR account.source_type <> 'SIMULATED'
       OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE id = p_approver AND user_id = p_user
          AND org_unit_id = p_unit AND role_code = 'APPROVER') THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_INELIGIBLE' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM public.legal_review_authorizations
        WHERE user_id = p_user AND org_unit_id = p_unit AND ended_at IS NULL)
       OR EXISTS (SELECT 1 FROM public.user_permissions
        WHERE user_id = p_user AND org_unit_id = p_unit AND permission_code = 'LEGAL_REVIEW') THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_EXISTS' USING ERRCODE = '23505';
    END IF;
    IF p_dry_run THEN RETURN jsonb_build_object('eligible', true); END IF;

    issued_at := clock_timestamp();
    INSERT INTO public.user_permissions(user_id, org_unit_id, permission_code)
        VALUES (p_user, p_unit, 'LEGAL_REVIEW') RETURNING id INTO grant_id;
    INSERT INTO public.legal_review_authorizations(
        approval_id, deployment_id, user_id, org_unit_id, approver_id, grant_id, operator_ref, reason, granted_at
    ) VALUES (p_approval, p_deployment, p_user, p_unit, p_approver, grant_id, operator_row.operator_ref, p_reason, issued_at)
        RETURNING * INTO permission_entry;
    UPDATE public.sessions SET revoked_at = greatest(created_at, issued_at) WHERE user_id = p_user AND revoked_at IS NULL;
    GET DIAGNOSTICS session_count = ROW_COUNT;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, after_json)
        VALUES (p_unit, 'LEGAL_REVIEW_GRANTED', 'LegalReviewAuthorization', permission_entry.id, p_reason, p_approval::text,
            to_jsonb(permission_entry) || jsonb_build_object('sessions_revoked', session_count));
    RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', false);
END;
$$;

-- Internal writer. Its callers hold the account and unit locks, or the
-- exclusive unit lock for bulk revocation. No executable grant to a login.
CREATE FUNCTION public.legal_review_end(p_id uuid, p_grant uuid, p_operator text, p_cause text, p_reason text, p_request uuid)
RETURNS public.legal_review_authorizations LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission_entry public.legal_review_authorizations;
BEGIN
    UPDATE public.legal_review_authorizations
        SET ended_at = greatest(granted_at, clock_timestamp()), ended_by = p_operator, end_reason = p_reason, end_cause = p_cause
        WHERE id = p_id AND grant_id = p_grant AND ended_at IS NULL RETURNING * INTO permission_entry;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
    DELETE FROM public.user_permissions WHERE id = p_grant AND user_id = permission_entry.user_id
        AND org_unit_id = permission_entry.org_unit_id AND permission_code = 'LEGAL_REVIEW';
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, before_json, after_json)
        VALUES (permission_entry.org_unit_id, 'LEGAL_REVIEW_REVOKED', 'LegalReviewAuthorization', permission_entry.id, p_reason,
            p_request::text, jsonb_build_object('grant_id', p_grant, 'open', true), to_jsonb(permission_entry));
    RETURN permission_entry;
END;
$$;

CREATE FUNCTION public.legal_review_revoke(p_deployment uuid, p_id uuid, p_grant uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    permission_entry public.legal_review_authorizations;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF coalesce(length(btrim(p_reason)), 0) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REASON_REQUIRED' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO permission_entry FROM public.legal_review_authorizations WHERE id = p_id AND grant_id = p_grant
        AND org_unit_id = operator_row.org_unit_id AND deployment_id = p_deployment;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.users WHERE id = permission_entry.user_id FOR NO KEY UPDATE;
    PERFORM 1 FROM public.org_units WHERE id = permission_entry.org_unit_id FOR SHARE;
    SELECT * INTO STRICT permission_entry FROM public.legal_review_authorizations WHERE id = p_id;
    IF permission_entry.ended_at IS NOT NULL THEN
        RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', true);
    END IF;
    permission_entry := public.legal_review_end(p_id, p_grant, operator_row.operator_ref, 'REVOKED', p_reason, gen_random_uuid());
    RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', false);
END;
$$;

CREATE FUNCTION public.legal_review_history(p_deployment uuid, p_user uuid)
RETURNS SETOF public.legal_review_authorizations LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    RETURN QUERY SELECT * FROM public.legal_review_authorizations a WHERE a.user_id = p_user
        AND a.org_unit_id = operator_row.org_unit_id AND a.deployment_id = p_deployment
        ORDER BY a.granted_at DESC, a.id DESC;
END;
$$;

CREATE FUNCTION public.legal_review_preflight(p_deployment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    RETURN jsonb_build_object('deployment_id', p_deployment, 'operator_ref', operator_row.operator_ref,
        'org_unit_id', operator_row.org_unit_id);
END;
$$;

-- The QA maintenance login alone receives EXECUTE on this writer. No admin API
-- calls it. Unlock/reactivation and provisioning a new role cannot issue a grant.
CREATE FUNCTION public.legal_review_change_conditions(
    p_deployment uuid, p_action text, p_subject uuid, p_other uuid, p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    account public.users;
    permission_entry public.legal_review_authorizations;
    change_id uuid := gen_random_uuid();
    changed_at timestamptz(3) := clock_timestamp();
    scope uuid;
    session_count integer := 0;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF p_subject IS NULL OR coalesce(length(btrim(p_reason)), 0) NOT BETWEEN 1 AND 500 OR p_action IS NULL
       OR p_action NOT IN ('APPROVER_CHANGED', 'UNIT_CHANGED', 'LOCKED', 'DISABLED', 'UNIT_DISABLED')
       OR ((p_action IN ('APPROVER_CHANGED', 'UNIT_CHANGED')) <> (p_other IS NOT NULL)) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_INVALID_MAINTENANCE' USING ERRCODE = '22023';
    END IF;
    IF p_action = 'UNIT_DISABLED' THEN
        scope := p_subject;
        PERFORM 1 FROM public.org_units WHERE id = scope AND active FOR NO KEY UPDATE;
        IF NOT FOUND OR scope <> operator_row.org_unit_id THEN
            RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
        END IF;
        FOR permission_entry IN SELECT * FROM public.legal_review_authorizations
            WHERE org_unit_id = scope AND ended_at IS NULL ORDER BY id
        LOOP
            PERFORM public.legal_review_end(permission_entry.id, permission_entry.grant_id, operator_row.operator_ref,
                p_action, p_reason, change_id);
        END LOOP;
        UPDATE public.org_units SET active = false, version = version + 1, updated_at = changed_at WHERE id = scope;
    ELSE
        SELECT * INTO account FROM public.users WHERE id = p_subject FOR NO KEY UPDATE;
        IF NOT FOUND OR account.org_unit_id <> operator_row.org_unit_id THEN
            RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
        END IF;
        scope := account.org_unit_id;
        PERFORM 1 FROM public.org_units
            WHERE id = scope OR (p_action = 'UNIT_CHANGED' AND id = p_other) ORDER BY id FOR SHARE;
        FOR permission_entry IN SELECT * FROM public.legal_review_authorizations WHERE user_id = p_subject AND ended_at IS NULL
            AND (p_action <> 'APPROVER_CHANGED' OR approver_id = p_other) ORDER BY id
        LOOP
            PERFORM public.legal_review_end(permission_entry.id, permission_entry.grant_id, operator_row.operator_ref,
                p_action, p_reason, change_id);
        END LOOP;
        IF p_action = 'APPROVER_CHANGED' THEN
            DELETE FROM public.user_roles WHERE id = p_other AND user_id = p_subject AND org_unit_id = scope
                AND role_code = 'APPROVER';
            IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_APPROVER_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
        ELSE
            IF p_action = 'UNIT_CHANGED' AND (p_other = scope OR NOT EXISTS (
                SELECT 1 FROM public.org_units WHERE id = p_other AND active AND source_type = 'SIMULATED'
            )) THEN
                RAISE EXCEPTION 'LEGAL_REVIEW_INVALID_UNIT' USING ERRCODE = '55000';
            END IF;
            UPDATE public.users SET org_unit_id = CASE WHEN p_action = 'UNIT_CHANGED' THEN p_other ELSE org_unit_id END,
                active = active AND p_action NOT IN ('LOCKED', 'DISABLED'),
                locked_at = CASE WHEN p_action = 'LOCKED' THEN coalesce(locked_at, changed_at) ELSE locked_at END,
                version = version + 1, updated_at = changed_at WHERE id = p_subject;
            UPDATE public.sessions SET revoked_at = greatest(created_at, changed_at)
                WHERE user_id = p_subject AND revoked_at IS NULL;
            GET DIAGNOSTICS session_count = ROW_COUNT;
        END IF;
    END IF;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, after_json)
        VALUES (scope, 'LEGAL_REVIEW_CONDITION_CHANGED', CASE WHEN p_action = 'UNIT_DISABLED' THEN 'OrgUnit' ELSE 'User' END,
            p_subject, p_reason, change_id::text, jsonb_build_object('operator_ref', operator_row.operator_ref,
                'cause', p_action, 'related_id', p_other, 'sessions_revoked', session_count));
END;
$$;

REVOKE ALL ON FUNCTION public.legal_review_immutable(), public.legal_review_guard_history(),
    public.legal_review_require_read_committed(), public.legal_review_guard_binding(),
    public.legal_review_qa_target(), public.legal_review_operator(uuid), public.legal_review_preflight(uuid),
    public.legal_review_issue(uuid, uuid, uuid, uuid, uuid, text, boolean),
    public.legal_review_end(uuid, uuid, text, text, text, uuid), public.legal_review_revoke(uuid, uuid, uuid, text),
    public.legal_review_history(uuid, uuid), public.legal_review_change_conditions(uuid, text, uuid, uuid, text)
    FROM PUBLIC;

COMMIT;

-- ----------------------------------------------------------------------------
-- [17/23] Migration: 20261128030000_simulated_procedure_confirmation
-- ----------------------------------------------------------------------------
BEGIN;

SET LOCAL search_path TO "public";

CREATE TABLE "procedure_draft_confirmations" (
    "record_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL,
    "snapshot" JSONB NOT NULL CHECK (jsonb_typeof("snapshot") = 'object'),
    CONSTRAINT "procedure_draft_confirmations_pkey" PRIMARY KEY ("record_id"),
    CONSTRAINT "procedure_draft_confirmations_record_id_revision_fkey"
        FOREIGN KEY ("record_id", "revision") REFERENCES "procedure_draft_revisions"("record_id", "revision")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_confirmations_confirmed_by_fkey"
        FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- Both paths lock the Case before checking the confirmed revision.
CREATE FUNCTION "check_procedure_draft_confirmation"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    case_state "case_status";
BEGIN
    SELECT c.status INTO case_state
    FROM "proceeding_records" p JOIN "violation_cases" c ON c.id = p.case_id
    WHERE p.id = NEW.record_id
    FOR UPDATE OF c;

    IF EXISTS (SELECT 1 FROM "procedure_draft_confirmations" WHERE record_id = NEW.record_id) THEN
        RAISE EXCEPTION 'confirmed proceeding draft is immutable' USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'procedure_draft_confirmations' AND (
        case_state IS DISTINCT FROM 'UNDER_RESOLUTION' OR NOT EXISTS (
            SELECT 1 FROM "procedure_draft_revisions" r
            WHERE r.record_id = NEW.record_id AND r.revision = NEW.revision AND r.evidence_count > 0
              AND NOT EXISTS (
                  SELECT 1 FROM "procedure_draft_revisions" newer
                  WHERE newer.record_id = r.record_id AND newer.revision > r.revision
              )
        )
    ) THEN
        RAISE EXCEPTION 'confirmation requires the current proceeding draft with evidence' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_confirmation_check"
BEFORE INSERT ON "procedure_draft_confirmations"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_confirmation"();

CREATE TRIGGER "procedure_draft_revision_unconfirmed_check"
BEFORE INSERT ON "procedure_draft_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_confirmation"();

CREATE TRIGGER "procedure_draft_confirmations_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_confirmations"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;

-- ----------------------------------------------------------------------------
-- [18/23] Migration: 20261129000000_demo_decision_issuance
-- ----------------------------------------------------------------------------
BEGIN;

-- AlterEnum
ALTER TYPE "penalty_rule_command" ADD VALUE 'VERIFY_DEMO';

-- AlterEnum
ALTER TYPE "sanction_decision_status" ADD VALUE 'ISSUED';

-- AlterEnum
ALTER TYPE "sanction_decision_command" ADD VALUE 'ISSUE_DEMO_DECISION';
ALTER TYPE "sanction_decision_command" ADD VALUE 'RECORD_DEMO_DECISION_DELIVERY';

-- CreateTable
CREATE TABLE "demo_rule_verifications" (
    "rule_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "case_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "grant_id" UUID NOT NULL,
    "approver_id" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL,
    "basis" JSONB NOT NULL,

    CONSTRAINT "demo_rule_verifications_pkey" PRIMARY KEY ("rule_id","revision")
);

-- CreateTable
CREATE TABLE "demo_decision_issuances" (
    "decision_id" UUID NOT NULL,
    "number" VARCHAR(60) NOT NULL,
    "rule_id" UUID NOT NULL,
    "rule_revision" INTEGER NOT NULL,
    "record_id" UUID NOT NULL,
    "authority_id" UUID NOT NULL,
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "demo_decision_issuances_pkey" PRIMARY KEY ("decision_id")
);

-- CreateTable
CREATE TABLE "demo_decision_deliveries" (
    "decision_id" UUID NOT NULL,
    "delivered_by" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "demo_decision_deliveries_pkey" PRIMARY KEY ("decision_id")
);

-- CreateIndex
CREATE INDEX "demo_rule_verifications_case_id_idx" ON "demo_rule_verifications"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "demo_decision_issuances_number_key" ON "demo_decision_issuances"("number");

-- AddForeignKey
ALTER TABLE "demo_rule_verifications" ADD CONSTRAINT "demo_rule_verifications_rule_id_revision_fkey" FOREIGN KEY ("rule_id", "revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_rule_verifications" ADD CONSTRAINT "demo_rule_verifications_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_rule_verifications" ADD CONSTRAINT "demo_rule_verifications_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_issuances" ADD CONSTRAINT "demo_decision_issuances_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "sanction_decisions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_issuances" ADD CONSTRAINT "demo_decision_issuances_rule_id_rule_revision_fkey" FOREIGN KEY ("rule_id", "rule_revision") REFERENCES "demo_rule_verifications"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_issuances" ADD CONSTRAINT "demo_decision_issuances_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "procedure_draft_confirmations"("record_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_issuances" ADD CONSTRAINT "demo_decision_issuances_authority_id_fkey" FOREIGN KEY ("authority_id") REFERENCES "authority_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_issuances" ADD CONSTRAINT "demo_decision_issuances_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_deliveries" ADD CONSTRAINT "demo_decision_deliveries_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "demo_decision_issuances"("decision_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "demo_decision_deliveries" ADD CONSTRAINT "demo_decision_deliveries_delivered_by_fkey" FOREIGN KEY ("delivered_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Preserve the original draft shapes and add the submitted shape for ISSUED.
ALTER TABLE sanction_decisions DROP CONSTRAINT sanction_decision_draft_shape;
ALTER TABLE sanction_decisions ADD CONSTRAINT sanction_decision_draft_shape CHECK (
    (submitted_revision IS NULL AND submitted_by IS NULL AND submitted_at IS NULL
        OR submitted_revision IS NOT NULL AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL
           AND current_revision IS NOT NULL AND submitted_revision = current_revision)
    AND
    (status::text = 'WITHDRAWN' AND current_revision IS NOT NULL AND withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL
        AND withdrawal_reason IS NOT NULL AND length(btrim(withdrawal_reason)) > 0
     OR status::text <> 'WITHDRAWN' AND withdrawn_at IS NULL AND withdrawn_by IS NULL AND withdrawal_reason IS NULL)
    AND
    (current_revision IS NULL AND submitted_revision IS NULL AND status::text <> 'ISSUED'
     OR current_revision IS NOT NULL AND current_revision > 0
        AND (status::text = 'DRAFT' AND submitted_revision IS NULL
             OR status::text IN ('PENDING_APPROVAL', 'ISSUED') AND submitted_revision IS NOT NULL
             OR status::text = 'WITHDRAWN'))
);

CREATE FUNCTION b2_demo_qa_target() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce(host(inet_server_addr()) = '127.0.0.1' AND inet_server_port() = 55447
       AND current_database() = 'quanlyphatnguoi_uc08_b2_qa'
       AND current_user = 'qlpn_uc08_b2_qa' AND session_user = 'qlpn_uc08_b2_qa'
       AND current_schema() ~ '^(public|b2_qa_[0-9a-f]{32})$', false)
$$;

CREATE FUNCTION check_b2_demo_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT b2_demo_qa_target() THEN
        RAISE EXCEPTION 'B2 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'demo_rule_verifications' THEN
      IF NOT EXISTS (
        SELECT 1 FROM penalty_rules p
        JOIN violation_cases c ON c.id = NEW.case_id AND c.org_unit_id = p.org_unit_id
        JOIN user_permissions g ON g.id = NEW.grant_id AND g.user_id = NEW.reviewer_id
            AND g.org_unit_id = p.org_unit_id AND g.permission_code = 'LEGAL_REVIEW'
        JOIN user_roles r ON r.id = NEW.approver_id AND r.user_id = NEW.reviewer_id
            AND r.org_unit_id = p.org_unit_id AND r.role_code = 'APPROVER'
        WHERE p.id = NEW.rule_id AND p.current_revision = NEW.revision AND p.archived_at IS NULL
          AND p.created_by <> NEW.reviewer_id AND NOT EXISTS (
              SELECT 1 FROM penalty_rule_revisions v WHERE v.rule_id = p.id AND v.saved_by = NEW.reviewer_id
          )
    ) THEN
        RAISE EXCEPTION 'invalid B2 rule verification' USING ERRCODE = '23514';
      END IF;
    ELSIF TG_TABLE_NAME = 'demo_decision_issuances' THEN
      IF NOT EXISTS (
        SELECT 1 FROM sanction_decisions d
        JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
        JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
        JOIN demo_rule_verifications v ON v.rule_id = NEW.rule_id AND v.revision = NEW.rule_revision AND v.case_id = d.case_id
        JOIN penalty_rules p ON p.id = v.rule_id AND p.current_revision = v.revision AND p.archived_at IS NULL
        WHERE d.id = NEW.decision_id AND d.status::text = 'PENDING_APPROVAL' AND b.record_id = NEW.record_id
    ) THEN
        RAISE EXCEPTION 'invalid B2 issuance references' USING ERRCODE = '23514';
      END IF;
    ELSE
      IF NOT EXISTS (
        SELECT 1 FROM demo_decision_issuances i JOIN sanction_decisions d ON d.id = i.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE i.decision_id = NEW.decision_id AND d.status::text = 'ISSUED'
          AND NEW.delivered_by = i.issued_by AND NEW.received_at >= i.issued_at
    ) THEN
        RAISE EXCEPTION 'invalid B2 delivery' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER demo_rule_verification_guard BEFORE INSERT ON demo_rule_verifications
FOR EACH ROW EXECUTE FUNCTION check_b2_demo_insert();
CREATE TRIGGER demo_decision_issuance_guard BEFORE INSERT ON demo_decision_issuances
FOR EACH ROW EXECUTE FUNCTION check_b2_demo_insert();
CREATE TRIGGER demo_decision_delivery_guard BEFORE INSERT ON demo_decision_deliveries
FOR EACH ROW EXECUTE FUNCTION check_b2_demo_insert();

CREATE TRIGGER demo_rule_verification_history BEFORE UPDATE OR DELETE OR TRUNCATE ON demo_rule_verifications
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();
CREATE TRIGGER demo_decision_issuance_history BEFORE UPDATE OR DELETE OR TRUNCATE ON demo_decision_issuances
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();
CREATE TRIGGER demo_decision_delivery_history BEFORE UPDATE OR DELETE OR TRUNCATE ON demo_decision_deliveries
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();

CREATE OR REPLACE FUNCTION check_sanction_decision_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status::text = 'ISSUED' THEN
        IF TG_OP = 'UPDATE' AND OLD.status::text = 'PENDING_APPROVAL'
            AND b2_demo_qa_target() AND NEW.submitted_revision IS NOT NULL
            AND (to_jsonb(NEW) - ARRAY['status', 'version']) = (to_jsonb(OLD) - ARRAY['status', 'version'])
            AND NEW.version = OLD.version + 1
            AND EXISTS (SELECT 1 FROM demo_decision_issuances i WHERE i.decision_id = NEW.id) THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.current_revision IS NULL OR
           (NEW.status::text = 'DRAFT' AND NEW.current_revision = 1 AND NEW.version = 1) THEN
            RETURN NEW;
        END IF;
    ELSIF OLD.current_revision IS NULL AND NEW.current_revision IS NULL THEN
        RETURN NEW;
    ELSIF NEW.id = OLD.id AND NEW.case_id = OLD.case_id AND NEW.source_type = OLD.source_type
        AND NEW.created_at = OLD.created_at AND NEW.version = OLD.version + 1 THEN
        IF OLD.status::text = 'DRAFT' THEN
            IF (NEW.status::text = 'DRAFT' AND NEW.current_revision = OLD.current_revision + 1)
            OR (NEW.status::text = 'PENDING_APPROVAL' AND NEW.current_revision = OLD.current_revision)
            OR (NEW.status::text = 'WITHDRAWN' AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision IS NULL) THEN
                RETURN NEW;
            END IF;
        ELSIF OLD.status::text = 'PENDING_APPROVAL' AND NEW.status::text = 'WITHDRAWN'
            AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision = OLD.submitted_revision
            AND NEW.submitted_by = OLD.submitted_by AND NEW.submitted_at = OLD.submitted_at THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'invalid internal decision draft lifecycle' USING ERRCODE = '23514';
END;
$$;

CREATE FUNCTION check_b2_issuance_committed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM sanction_decisions d JOIN violation_cases c ON c.id = d.case_id
        WHERE d.id = NEW.decision_id AND d.status::text = 'ISSUED' AND c.status = 'AWAITING_COMPLIANCE'
    ) THEN
        RAISE EXCEPTION 'B2 issuance requires both status updates' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER demo_issuance_commit_guard AFTER INSERT ON demo_decision_issuances
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_b2_issuance_committed();

COMMIT;

-- ----------------------------------------------------------------------------
-- [19/23] Migration: 20261129010000_demo_compliance
-- ----------------------------------------------------------------------------
BEGIN;

ALTER TYPE "case_receipt_command" ADD VALUE 'RECORD_DEMO_COMPLIANCE';
ALTER TYPE "case_receipt_command" ADD VALUE 'REVIEW_DEMO_COMPLIANCE';
ALTER TYPE "case_receipt_command" ADD VALUE 'CLOSE_COMPLIED';
CREATE TYPE "compliance_outcome" AS ENUM ('VERIFIED', 'REJECTED');

CREATE TABLE "compliance_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "decision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "receipt_code" VARCHAR(45) NOT NULL,
    "paid_amount" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "notes" VARCHAR(500) NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "compliance_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compliance_records_decision_id_fkey" FOREIGN KEY ("decision_id")
        REFERENCES "demo_decision_deliveries"("decision_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "compliance_records_recorded_by_fkey" FOREIGN KEY ("recorded_by")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "compliance_record_shape" CHECK (
        "revision" > 0 AND "paid_amount" > 0 AND "paid_at" <= "recorded_at"
        AND "receipt_code" ~ '^DEMO-[A-Z0-9-]{3,40}$' AND length(btrim("notes")) > 0
    )
);
CREATE UNIQUE INDEX "compliance_records_decision_id_revision_key" ON "compliance_records"("decision_id", "revision");

CREATE TABLE "compliance_reviews" (
    "record_id" UUID NOT NULL,
    "outcome" "compliance_outcome" NOT NULL,
    "reason" VARCHAR(500),
    "reviewed_by" UUID NOT NULL,
    "reviewed_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "compliance_reviews_pkey" PRIMARY KEY ("record_id"),
    CONSTRAINT "compliance_reviews_record_id_fkey" FOREIGN KEY ("record_id")
        REFERENCES "compliance_records"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "compliance_reviews_reviewed_by_fkey" FOREIGN KEY ("reviewed_by")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "compliance_review_shape" CHECK (
        ("outcome" = 'VERIFIED' AND "reason" IS NULL)
        OR ("outcome" = 'REJECTED' AND length(btrim(coalesce("reason", ''))) > 0)
    )
);

ALTER TABLE "case_command_receipts"
    ADD COLUMN "result_compliance_id" UUID,
    ADD CONSTRAINT "case_command_receipts_result_compliance_id_fkey"
        FOREIGN KEY ("result_compliance_id") REFERENCES "compliance_records"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    DROP CONSTRAINT "case_receipt_result_check",
    ADD CONSTRAINT "case_receipt_result_check" CHECK (
        CASE "command"::text
            WHEN 'RECOVER_PROCESSOR_ASSIGNMENT' THEN
                "result_status" IS NOT NULL AND "result_status" IN ('AWAITING_CONTACT', 'UNDER_RESOLUTION')
            WHEN 'CLOSE_NO_PENALTY' THEN "result_status" IS NOT NULL AND "result_status" = 'CLOSED_NO_PENALTY'
            WHEN 'RECORD_DEMO_COMPLIANCE' THEN "result_status" IS NOT NULL AND "result_status" = 'AWAITING_COMPLIANCE'
            WHEN 'REVIEW_DEMO_COMPLIANCE' THEN "result_status" IS NOT NULL AND "result_status" = 'AWAITING_COMPLIANCE'
            WHEN 'CLOSE_COMPLIED' THEN "result_status" IS NOT NULL AND "result_status" = 'CLOSED_COMPLIED'
            ELSE "result_status" IS NULL
        END
        AND ("result_compliance_id" IS NOT NULL) =
            ("command"::text IN ('RECORD_DEMO_COMPLIANCE', 'REVIEW_DEMO_COMPLIANCE', 'CLOSE_COMPLIED'))
    );

CREATE FUNCTION check_b3_compliance_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT b2_demo_qa_target() THEN
        RAISE EXCEPTION 'B3 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'compliance_records' THEN
        IF EXISTS (
            SELECT 1 FROM sanction_decisions d
            JOIN violation_cases c ON c.id = d.case_id
            JOIN demo_decision_issuances i ON i.decision_id = d.id
            JOIN demo_decision_deliveries l ON l.decision_id = d.id
            WHERE d.id = NEW.decision_id AND d.status::text = 'ISSUED' AND c.status = 'AWAITING_COMPLIANCE'
                AND d.source_type = 'SIMULATED' AND c.source_type = 'SIMULATED'
                AND (i.snapshot->'basis'->>'obligation') = 'FINE_ONLY'
                AND i.snapshot->'fineAmount' = to_jsonb(NEW.paid_amount)
                AND (l.snapshot->'receiptConfirmed') = 'true'::jsonb
                AND NEW.paid_at BETWEEN l.received_at AND (l.snapshot->>'dueAt')::timestamptz
                AND NEW.revision = 1 + coalesce((
                    SELECT max(r.revision) FROM compliance_records r WHERE r.decision_id = d.id
                ), 0)
                AND NOT EXISTS (
                    SELECT 1 FROM compliance_records r JOIN compliance_reviews v ON v.record_id = r.id
                    WHERE r.decision_id = d.id AND v.outcome = 'VERIFIED'
                )
        ) THEN RETURN NEW;
        END IF;
    ELSIF EXISTS (
        SELECT 1 FROM compliance_records r JOIN sanction_decisions d ON d.id = r.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE r.id = NEW.record_id AND d.status::text = 'ISSUED'
            AND NEW.reviewed_by <> r.recorded_by AND NEW.reviewed_at >= r.recorded_at
            AND NOT EXISTS (
                SELECT 1 FROM compliance_records later WHERE later.decision_id = d.id AND later.revision > r.revision
            )
    ) THEN RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invalid simulated compliance' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER compliance_record_insert_guard BEFORE INSERT ON compliance_records
FOR EACH ROW EXECUTE FUNCTION check_b3_compliance_insert();
CREATE TRIGGER compliance_review_insert_guard BEFORE INSERT ON compliance_reviews
FOR EACH ROW EXECUTE FUNCTION check_b3_compliance_insert();
CREATE TRIGGER compliance_record_history BEFORE UPDATE OR DELETE OR TRUNCATE ON compliance_records
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();
CREATE TRIGGER compliance_review_history BEFORE UPDATE OR DELETE OR TRUNCATE ON compliance_reviews
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();

CREATE FUNCTION check_b3_complied_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT b2_demo_qa_target() OR OLD.status <> 'AWAITING_COMPLIANCE'
        OR NEW.closed_at IS NULL OR NEW.version <> OLD.version + 1
        OR EXISTS (SELECT 1 FROM case_assignments a WHERE a.case_id = NEW.id AND a.ended_at IS NULL)
        OR EXISTS (SELECT 1 FROM publication_editions e WHERE e.case_id = NEW.id AND e.status = 'PUBLISHED')
        OR NOT EXISTS (
            SELECT 1 FROM case_command_receipts k
            JOIN compliance_records r ON r.id = k.result_compliance_id
            JOIN compliance_reviews v ON v.record_id = r.id AND v.outcome = 'VERIFIED'
            JOIN sanction_decisions d ON d.id = r.decision_id AND d.status::text = 'ISSUED' AND d.case_id = NEW.id
            WHERE k.case_id = NEW.id AND k.command::text = 'CLOSE_COMPLIED' AND k.result_version = NEW.version
        )
    THEN
        RAISE EXCEPTION 'Invalid simulated complied closure' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER compliance_case_close_guard AFTER UPDATE ON violation_cases
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'CLOSED_COMPLIED')
EXECUTE FUNCTION check_b3_complied_close();

COMMIT;

-- ----------------------------------------------------------------------------
-- [20/23] Migration: 20261203000000_v2_simple_workflow
-- ----------------------------------------------------------------------------
BEGIN;

CREATE FUNCTION v2_workflow_target() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(host(inet_server_addr()) = '127.0.0.1' AND inet_server_port() = 55460
    AND current_database() = 'quanlyphatnguoi_v2'
    AND current_user = 'qlpn_v2_app' AND session_user = 'qlpn_v2_app'
    AND current_schema() = 'public' AND current_setting('cluster_name') = 'qlpn-v2', false)
$$;

CREATE TABLE v2_workflow_staff (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  org_unit_id uuid NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_workflow_staff_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_workflow_cases (
  case_id uuid PRIMARY KEY REFERENCES violation_cases(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2_workflow_staff(user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_workflow_cases_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_decision_templates (
  id uuid PRIMARY KEY,
  org_unit_id uuid NOT NULL UNIQUE REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  title text NOT NULL,
  basis jsonb NOT NULL CHECK (basis->>'profile' = 'B0-CAR-SPEED-20261012'
    AND basis->>'status' = 'ACCEPTED_FOR_DEMO'),
  CONSTRAINT v2_decision_templates_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_citizens (
  id uuid PRIMARY KEY,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^DEMO-V2-[A-Z0-9-]{3,24}$'),
  display_name_mock text NOT NULL,
  org_unit_id uuid NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_citizens_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_citizen_case_links (
  case_id uuid PRIMARY KEY REFERENCES v2_workflow_cases(case_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  citizen_id uuid NOT NULL REFERENCES v2_citizens(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  record_id uuid NOT NULL REFERENCES procedure_draft_confirmations(record_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  linked_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  linked_at timestamptz(3) NOT NULL DEFAULT now(),
  case_version integer NOT NULL CHECK (case_version > 1),
  CONSTRAINT v2_citizen_case_links_target CHECK (v2_workflow_target())
);
CREATE INDEX v2_citizen_case_links_citizen_id_idx ON v2_citizen_case_links(citizen_id);

CREATE FUNCTION check_v2_citizen_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM v2_workflow_cases w
    JOIN v2_workflow_staff s ON s.user_id = w.staff_id
    JOIN violation_cases c ON c.id = w.case_id AND c.org_unit_id = s.org_unit_id
    JOIN v2_citizens citizen ON citizen.id = NEW.citizen_id AND citizen.org_unit_id = c.org_unit_id
    JOIN proceeding_records r ON r.case_id = c.id AND r.id = NEW.record_id
    JOIN procedure_draft_confirmations p ON p.record_id = r.id
    JOIN case_assignments a ON a.case_id = c.id AND a.duty = 'PROCESSOR'
      AND a.ended_at IS NULL AND a.assigned_to = NEW.linked_by
    WHERE w.case_id = NEW.case_id AND w.staff_id = NEW.linked_by
      AND c.status IN ('UNDER_RESOLUTION', 'AWAITING_COMPLIANCE') AND c.version = NEW.case_version
      AND p.snapshot->>'driverReference' = citizen.reference AND p.snapshot->>'driverNameMock' = citizen.display_name_mock
  ) THEN
    RAISE EXCEPTION 'V2 citizen link requires the confirmed driver and assigned staff' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER v2_citizen_link_guard BEFORE INSERT ON v2_citizen_case_links
FOR EACH ROW EXECUTE FUNCTION check_v2_citizen_link();
CREATE TRIGGER v2_citizen_link_history BEFORE UPDATE OR DELETE OR TRUNCATE ON v2_citizen_case_links
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();
CREATE TRIGGER v2_decision_template_history BEFORE UPDATE OR DELETE OR TRUNCATE ON v2_decision_templates
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();

ALTER TABLE demo_decision_issuances ALTER COLUMN rule_id DROP NOT NULL,
  ALTER COLUMN rule_revision DROP NOT NULL,
  ADD COLUMN v2_template_id uuid REFERENCES v2_decision_templates(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT demo_decision_basis_exclusive CHECK (
    (v2_template_id IS NULL AND rule_id IS NOT NULL AND rule_revision IS NOT NULL)
    OR (v2_template_id IS NOT NULL AND rule_id IS NULL AND rule_revision IS NULL AND v2_workflow_target())
  );

CREATE FUNCTION check_v2_demo_decision(p_decision uuid, p_template uuid, p_record uuid, p_issuer uuid, p_authority uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM sanction_decisions d
    JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
    JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
    JOIN camera_events e ON e.id = c.event_id AND e.org_unit_id = c.org_unit_id
    JOIN camera_sources cs ON cs.id = e.camera_source_id AND cs.code = 'V2-B0' AND cs.source_type = 'SIMULATED'
    JOIN violation_types v ON v.id = c.violation_type_id AND v.code = 'DEMO-B2-SPEED'
    JOIN v2_workflow_cases w ON w.case_id = c.id AND w.staff_id = p_issuer
    JOIN v2_workflow_staff s ON s.user_id = w.staff_id AND s.org_unit_id = c.org_unit_id
    JOIN v2_decision_templates t ON t.id = p_template AND t.org_unit_id = c.org_unit_id
    JOIN case_assignments a ON a.case_id = c.id AND a.duty = 'APPROVER' AND a.ended_at IS NULL AND a.assigned_to = s.user_id
    JOIN user_roles g ON g.user_id = s.user_id AND g.org_unit_id = s.org_unit_id
      AND g.role_code = 'APPROVER' AND g.authority_profile_id = p_authority
    JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
    WHERE d.id = p_decision AND d.status = 'PENDING_APPROVAL' AND d.source_type = 'SIMULATED'
      AND b.record_id = p_record AND c.source_type = 'SIMULATED' AND e.source_type = 'SIMULATED'
      AND e.created_by_id = p_issuer AND c.plate_observed LIKE 'SIM-V2-%'
      AND c.vehicle_type_observed = 'CAR' AND c.occurred_at_snapshot = '2026-10-12 02:00:00+00'
  )
$$;

CREATE OR REPLACE FUNCTION check_b2_demo_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF v2_workflow_target() AND TG_TABLE_NAME = 'demo_decision_issuances' THEN
      IF NOT check_v2_demo_decision(NEW.decision_id, NEW.v2_template_id, NEW.record_id, NEW.issued_by, NEW.authority_id) THEN
        RAISE EXCEPTION 'invalid V2 demo issuance references' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;
    IF NOT b2_demo_qa_target() AND NOT (v2_workflow_target() AND TG_TABLE_NAME = 'demo_decision_deliveries') THEN
        RAISE EXCEPTION 'B2 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'demo_rule_verifications' THEN
      IF NOT EXISTS (
        SELECT 1 FROM penalty_rules p
        JOIN violation_cases c ON c.id = NEW.case_id AND c.org_unit_id = p.org_unit_id
        JOIN user_permissions g ON g.id = NEW.grant_id AND g.user_id = NEW.reviewer_id
            AND g.org_unit_id = p.org_unit_id AND g.permission_code = 'LEGAL_REVIEW'
        JOIN user_roles r ON r.id = NEW.approver_id AND r.user_id = NEW.reviewer_id
            AND r.org_unit_id = p.org_unit_id AND r.role_code = 'APPROVER'
        WHERE p.id = NEW.rule_id AND p.current_revision = NEW.revision AND p.archived_at IS NULL
          AND p.created_by <> NEW.reviewer_id AND NOT EXISTS (
              SELECT 1 FROM penalty_rule_revisions v WHERE v.rule_id = p.id AND v.saved_by = NEW.reviewer_id
          )
    ) THEN
        RAISE EXCEPTION 'invalid B2 rule verification' USING ERRCODE = '23514';
      END IF;
    ELSIF TG_TABLE_NAME = 'demo_decision_issuances' THEN
      IF NOT EXISTS (
        SELECT 1 FROM sanction_decisions d
        JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
        JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
        JOIN demo_rule_verifications v ON v.rule_id = NEW.rule_id AND v.revision = NEW.rule_revision AND v.case_id = d.case_id
        JOIN penalty_rules p ON p.id = v.rule_id AND p.current_revision = v.revision AND p.archived_at IS NULL
        WHERE d.id = NEW.decision_id AND d.status::text = 'PENDING_APPROVAL' AND b.record_id = NEW.record_id
    ) THEN
        RAISE EXCEPTION 'invalid B2 issuance references' USING ERRCODE = '23514';
      END IF;
    ELSE
      IF NOT EXISTS (
        SELECT 1 FROM demo_decision_issuances i JOIN sanction_decisions d ON d.id = i.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE i.decision_id = NEW.decision_id AND d.status::text = 'ISSUED'
          AND (NOT v2_workflow_target() OR i.v2_template_id IS NOT NULL)
          AND NEW.delivered_by = i.issued_by AND NEW.received_at >= i.issued_at
    ) THEN
        RAISE EXCEPTION 'invalid B2 delivery' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_sanction_decision_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status::text = 'ISSUED' THEN
        IF TG_OP = 'UPDATE' AND OLD.status::text = 'PENDING_APPROVAL'
            AND (b2_demo_qa_target() OR v2_workflow_target()) AND NEW.submitted_revision IS NOT NULL
            AND (to_jsonb(NEW) - ARRAY['status', 'version']) = (to_jsonb(OLD) - ARRAY['status', 'version'])
            AND NEW.version = OLD.version + 1
            AND EXISTS (SELECT 1 FROM demo_decision_issuances i WHERE i.decision_id = NEW.id
                AND (NOT v2_workflow_target() OR i.v2_template_id IS NOT NULL)) THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.current_revision IS NULL OR
           (NEW.status::text = 'DRAFT' AND NEW.current_revision = 1 AND NEW.version = 1) THEN
            RETURN NEW;
        END IF;
    ELSIF OLD.current_revision IS NULL AND NEW.current_revision IS NULL THEN
        RETURN NEW;
    ELSIF NEW.id = OLD.id AND NEW.case_id = OLD.case_id AND NEW.source_type = OLD.source_type
        AND NEW.created_at = OLD.created_at AND NEW.version = OLD.version + 1 THEN
        IF OLD.status::text = 'DRAFT' THEN
            IF (NEW.status::text = 'DRAFT' AND NEW.current_revision = OLD.current_revision + 1)
            OR (NEW.status::text = 'PENDING_APPROVAL' AND NEW.current_revision = OLD.current_revision)
            OR (NEW.status::text = 'WITHDRAWN' AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision IS NULL) THEN
                RETURN NEW;
            END IF;
        ELSIF OLD.status::text = 'PENDING_APPROVAL' AND NEW.status::text = 'WITHDRAWN'
            AND NEW.current_revision = OLD.current_revision AND NEW.submitted_revision = OLD.submitted_revision
            AND NEW.submitted_by = OLD.submitted_by AND NEW.submitted_at = OLD.submitted_at THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'invalid internal decision draft lifecycle' USING ERRCODE = '23514';
END;
$$;

COMMIT;

-- ----------------------------------------------------------------------------
-- [21/23] Migration: 20261203010000_v2_citizen_compliance
-- ----------------------------------------------------------------------------
BEGIN;

ALTER TABLE v2_citizens ADD COLUMN user_id uuid UNIQUE REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION check_v2_citizen_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference OR NEW.display_name_mock <> OLD.display_name_mock
            OR NEW.org_unit_id <> OLD.org_unit_id OR (OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id)
        THEN
            RAISE EXCEPTION 'V2 citizen identity is immutable' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.org_unit_id = NEW.org_unit_id
            AND u.source_type = 'SIMULATED' AND u.display_name_mock = NEW.display_name_mock
            AND NOT EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id)
    ) THEN
        RAISE EXCEPTION 'V2 citizen requires a separate simulated account' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER v2_citizen_account_guard BEFORE INSERT OR UPDATE ON v2_citizens
FOR EACH ROW EXECUTE FUNCTION check_v2_citizen_account();

CREATE FUNCTION v2_compliance_subject(p_decision uuid, p_citizen_user uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM sanction_decisions d
        JOIN demo_decision_issuances i ON i.decision_id = d.id AND i.v2_template_id IS NOT NULL
        JOIN demo_decision_deliveries delivery ON delivery.decision_id = d.id
        JOIN violation_cases c ON c.id = d.case_id AND c.source_type = 'SIMULATED'
        JOIN org_units o ON o.id = c.org_unit_id AND o.active AND o.source_type = 'SIMULATED'
        JOIN v2_citizen_case_links l ON l.case_id = c.id AND l.record_id = i.record_id
        JOIN v2_citizens person ON person.id = l.citizen_id AND person.org_unit_id = c.org_unit_id
        JOIN users u ON u.id = person.user_id AND u.org_unit_id = c.org_unit_id
            AND u.active AND u.locked_at IS NULL AND u.source_type = 'SIMULATED'
        WHERE d.id = p_decision AND d.source_type = 'SIMULATED' AND u.id = p_citizen_user
            AND i.snapshot->>'driverReference' = person.reference AND i.snapshot->>'driverNameMock' = person.display_name_mock
            AND delivery.snapshot->>'driverReference' = person.reference
            AND delivery.snapshot->>'driverNameMock' = person.display_name_mock
            AND NOT EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id)
    )
$$;

CREATE FUNCTION v2_compliance_approver(p_case uuid, p_user uuid, p_ended_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM v2_workflow_cases w
        JOIN v2_workflow_staff s ON s.user_id = w.staff_id
        JOIN violation_cases c ON c.id = w.case_id AND c.org_unit_id = s.org_unit_id
        JOIN org_units o ON o.id = c.org_unit_id AND o.active
        JOIN users u ON u.id = s.user_id AND u.org_unit_id = c.org_unit_id AND u.active AND u.locked_at IS NULL
        JOIN case_assignments a ON a.case_id = c.id AND a.assigned_to = u.id AND a.duty = 'APPROVER'
            AND a.ended_at IS NOT DISTINCT FROM p_ended_at
        JOIN user_roles g ON g.user_id = u.id AND g.org_unit_id = c.org_unit_id AND g.role_code = 'APPROVER'
        JOIN authority_profiles p ON p.id = g.authority_profile_id AND p.source_type = 'SIMULATED'
            AND 'ISSUE_DECISION' = ANY(p.permitted_actions) AND p.scope_conditions->'orgUnitIds' ? c.org_unit_id::text
            AND p.effective_from <= statement_timestamp() AND (p.effective_to IS NULL OR p.effective_to > statement_timestamp())
        WHERE w.case_id = p_case AND w.staff_id = p_user
    )
$$;

CREATE OR REPLACE FUNCTION check_b3_compliance_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT b2_demo_qa_target() AND NOT v2_workflow_target() THEN
        RAISE EXCEPTION 'B3 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'compliance_records' THEN
        IF EXISTS (
            SELECT 1 FROM sanction_decisions d
            JOIN violation_cases c ON c.id = d.case_id
            JOIN demo_decision_issuances i ON i.decision_id = d.id
            JOIN demo_decision_deliveries l ON l.decision_id = d.id
            WHERE d.id = NEW.decision_id AND d.status::text = 'ISSUED' AND c.status = 'AWAITING_COMPLIANCE'
                AND d.source_type = 'SIMULATED' AND c.source_type = 'SIMULATED'
                AND (i.snapshot->'basis'->>'obligation') = 'FINE_ONLY'
                AND i.snapshot->'fineAmount' = to_jsonb(NEW.paid_amount)
                AND (NOT v2_workflow_target() OR (NEW.revision = 1 AND v2_compliance_subject(d.id, NEW.recorded_by)))
                AND (l.snapshot->'receiptConfirmed') = 'true'::jsonb
                AND NEW.paid_at BETWEEN l.received_at AND (l.snapshot->>'dueAt')::timestamptz
                AND NEW.revision = 1 + coalesce((
                    SELECT max(r.revision) FROM compliance_records r WHERE r.decision_id = d.id
                ), 0)
                AND NOT EXISTS (
                    SELECT 1 FROM compliance_records r JOIN compliance_reviews v ON v.record_id = r.id
                    WHERE r.decision_id = d.id AND v.outcome = 'VERIFIED'
                )
        ) THEN RETURN NEW;
        END IF;
    ELSIF EXISTS (
        SELECT 1 FROM compliance_records r JOIN sanction_decisions d ON d.id = r.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE r.id = NEW.record_id AND d.status::text = 'ISSUED'
            AND NEW.reviewed_by <> r.recorded_by AND NEW.reviewed_at >= r.recorded_at
            AND (NOT v2_workflow_target() OR (NEW.outcome = 'VERIFIED'
                AND v2_compliance_subject(d.id, r.recorded_by)
                AND v2_compliance_approver(c.id, NEW.reviewed_by, NULL)))
            AND NOT EXISTS (
                SELECT 1 FROM compliance_records later WHERE later.decision_id = d.id AND later.revision > r.revision
            )
    ) THEN RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invalid simulated compliance' USING ERRCODE = '23514';
END;
$$;

CREATE OR REPLACE FUNCTION check_b3_complied_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NOT b2_demo_qa_target() AND NOT v2_workflow_target()) OR OLD.status <> 'AWAITING_COMPLIANCE'
        OR NEW.closed_at IS NULL OR NEW.version <> OLD.version + 1
        OR EXISTS (SELECT 1 FROM case_assignments a WHERE a.case_id = NEW.id AND a.ended_at IS NULL)
        OR EXISTS (SELECT 1 FROM publication_editions e WHERE e.case_id = NEW.id AND e.status = 'PUBLISHED')
        OR NOT EXISTS (
            SELECT 1 FROM case_command_receipts k
            JOIN compliance_records r ON r.id = k.result_compliance_id
            JOIN compliance_reviews v ON v.record_id = r.id AND v.outcome = 'VERIFIED'
            JOIN sanction_decisions d ON d.id = r.decision_id AND d.status::text = 'ISSUED' AND d.case_id = NEW.id
            WHERE k.case_id = NEW.id AND k.command::text = 'CLOSE_COMPLIED' AND k.result_version = NEW.version
                AND (NOT v2_workflow_target() OR (v2_compliance_subject(d.id, r.recorded_by)
                    AND v2_compliance_approver(NEW.id, k.actor_id, NEW.closed_at)))
        )
    THEN
        RAISE EXCEPTION 'Invalid simulated complied closure' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

COMMIT;

-- ----------------------------------------------------------------------------
-- [22/23] Migration: 20261205000000_v25_realistic_vietnam_codes
-- ----------------------------------------------------------------------------
BEGIN;

CREATE OR REPLACE FUNCTION check_v2_demo_decision(p_decision uuid, p_template uuid, p_record uuid, p_issuer uuid, p_authority uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM sanction_decisions d
    JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
    JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
    JOIN camera_events e ON e.id = c.event_id AND e.org_unit_id = c.org_unit_id
    JOIN camera_sources cs ON cs.id = e.camera_source_id AND cs.code = 'V2-B0' AND cs.source_type = 'SIMULATED'
    JOIN violation_types v ON v.id = c.violation_type_id AND v.code = 'DEMO-B2-SPEED'
    JOIN v2_workflow_cases w ON w.case_id = c.id AND w.staff_id = p_issuer
    JOIN v2_workflow_staff s ON s.user_id = w.staff_id AND s.org_unit_id = c.org_unit_id
    JOIN v2_decision_templates t ON t.id = p_template AND t.org_unit_id = c.org_unit_id
    JOIN case_assignments a ON a.case_id = c.id AND a.duty = 'APPROVER' AND a.ended_at IS NULL AND a.assigned_to = s.user_id
    JOIN user_roles g ON g.user_id = s.user_id AND g.org_unit_id = s.org_unit_id
      AND g.role_code = 'APPROVER' AND g.authority_profile_id = p_authority
    JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
    WHERE d.id = p_decision AND d.status = 'PENDING_APPROVAL' AND d.source_type = 'SIMULATED'
      AND b.record_id = p_record AND c.source_type = 'SIMULATED' AND e.source_type = 'SIMULATED'
      AND e.created_by_id = p_issuer
      AND (
        c.plate_observed LIKE 'SIM-V2-%'
        OR (
          c.plate_normalized ~ '^[1-9][0-9][A-Z][0-9]{4,5}$'
          AND substr(c.plate_normalized, 1, 2) NOT IN ('10', '13', '42', '44', '45', '46', '87', '91', '96')
        )
      )
      AND c.vehicle_type_observed = 'CAR' AND c.occurred_at_snapshot = '2026-10-12 02:00:00+00'
  )
$$;

ALTER TABLE "delivery_attempts"
  DROP CONSTRAINT "delivery_attempts_final_outcome_check",
  ADD CONSTRAINT "delivery_attempts_final_outcome_check" CHECK (
    "result_at" >= "attempted_at"
    AND ("receipt_reference_mock" IS NULL OR "receipt_reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$')
    AND (
      ("status" = 'FAILED' AND length(btrim(coalesce("failure_reason", ''))) BETWEEN 1 AND 500)
      OR ("status" = 'SUCCESS' AND "failure_reason" IS NULL AND "receipt_reference_mock" IS NOT NULL)
    )
  );

ALTER TABLE "proceeding_records"
  DROP CONSTRAINT "proceeding_record_shape",
  ADD CONSTRAINT "proceeding_record_shape" CHECK (
    "reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$' AND
    CASE "kind"::text
      WHEN 'NO_PENALTY_PROPOSAL' THEN
        "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL
        AND "procedure_code" IS NULL AND coalesce("basis_code", '') = 'VEHICLE_MISIDENTIFIED'
        AND length(btrim(coalesce("proposal_reason", ''))) BETWEEN 1 AND 500
        AND "evidence_id" IS NOT NULL AND "proposal_version" IS NOT NULL AND "proposal_version" > 1
      ELSE
        "basis_code" IS NULL AND "proposal_reason" IS NULL AND "evidence_id" IS NULL AND "proposal_version" IS NULL
        AND (
          ("kind" = 'CONTACT' AND "contact_channel" IS NOT NULL AND "contact_outcome" IS NOT NULL
            AND "delivery_attempt_id" IS NOT NULL AND "procedure_code" IS NULL)
          OR ("kind" = 'PROCEDURE_DRAFT' AND "procedure_code" IS NOT NULL
            AND "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL)
        )
    END
  );

ALTER TABLE "compliance_records"
  DROP CONSTRAINT "compliance_record_shape",
  ADD CONSTRAINT "compliance_record_shape" CHECK (
    "revision" > 0 AND "paid_amount" > 0 AND "paid_at" <= "recorded_at"
    AND "receipt_code" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$'
    AND length(btrim("notes")) > 0
  );

ALTER TABLE "v2_citizens"
  DROP CONSTRAINT IF EXISTS "v2_citizens_reference_check",
  ADD CONSTRAINT "v2_citizens_reference_check" CHECK (
    "reference" ~ '^(?:DEMO-V2-[A-Z0-9-]{3,24}|ND-AH-[A-Z0-9-]{2,26})$'
  );

ALTER TABLE "notices"
  ALTER COLUMN "notice_number" SET DEFAULT ('TB-AH-'::text || nextval('notice_number_seq'::regclass));

COMMIT;

-- ----------------------------------------------------------------------------
-- [23/23] Migration: 20261206000000_v25_hanoi_admin_codes
-- ----------------------------------------------------------------------------
BEGIN;

ALTER TABLE "delivery_attempts"
  DROP CONSTRAINT "delivery_attempts_final_outcome_check",
  ADD CONSTRAINT "delivery_attempts_final_outcome_check" CHECK (
    "result_at" >= "attempted_at"
    AND ("receipt_reference_mock" IS NULL OR "receipt_reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$')
    AND (
      ("status" = 'FAILED' AND length(btrim(coalesce("failure_reason", ''))) BETWEEN 1 AND 500)
      OR ("status" = 'SUCCESS' AND "failure_reason" IS NULL AND "receipt_reference_mock" IS NOT NULL)
    )
  );

ALTER TABLE "proceeding_records"
  DROP CONSTRAINT "proceeding_record_shape",
  ADD CONSTRAINT "proceeding_record_shape" CHECK (
    "reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$' AND
    CASE "kind"::text
      WHEN 'NO_PENALTY_PROPOSAL' THEN
        "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL
        AND "procedure_code" IS NULL AND coalesce("basis_code", '') = 'VEHICLE_MISIDENTIFIED'
        AND length(btrim(coalesce("proposal_reason", ''))) BETWEEN 1 AND 500
        AND "evidence_id" IS NOT NULL AND "proposal_version" IS NOT NULL AND "proposal_version" > 1
      ELSE
        "basis_code" IS NULL AND "proposal_reason" IS NULL AND "evidence_id" IS NULL AND "proposal_version" IS NULL
        AND (
          ("kind" = 'CONTACT' AND "contact_channel" IS NOT NULL AND "contact_outcome" IS NOT NULL
            AND "delivery_attempt_id" IS NOT NULL AND "procedure_code" IS NULL)
          OR ("kind" = 'PROCEDURE_DRAFT' AND "procedure_code" IS NOT NULL
            AND "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL)
        )
    END
  );

ALTER TABLE "compliance_records"
  DROP CONSTRAINT "compliance_record_shape",
  ADD CONSTRAINT "compliance_record_shape" CHECK (
    "revision" > 0 AND "paid_amount" > 0 AND "paid_at" <= "recorded_at"
    AND "receipt_code" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$'
    AND length(btrim("notes")) > 0
  );

ALTER TABLE "v2_citizens"
  DROP CONSTRAINT IF EXISTS "v2_citizens_reference_check",
  ADD CONSTRAINT "v2_citizens_reference_check" CHECK (
    "reference" ~ '^(?:DEMO-V2-[A-Z0-9-]{3,24}|ND-HN-[A-Z0-9-]{2,26})$'
  );

ALTER TABLE "notices"
  ALTER COLUMN "notice_number" SET DEFAULT ('TB-HN-'::text || nextval('notice_number_seq'::regclass));

COMMIT;
