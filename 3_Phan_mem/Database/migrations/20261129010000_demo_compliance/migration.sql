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
