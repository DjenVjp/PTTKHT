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
