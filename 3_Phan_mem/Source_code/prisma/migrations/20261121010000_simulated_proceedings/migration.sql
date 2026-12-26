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

