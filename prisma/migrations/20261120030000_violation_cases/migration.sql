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
