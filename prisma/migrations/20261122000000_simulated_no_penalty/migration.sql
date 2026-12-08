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
