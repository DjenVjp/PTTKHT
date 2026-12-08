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
