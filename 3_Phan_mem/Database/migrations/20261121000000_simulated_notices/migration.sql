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
