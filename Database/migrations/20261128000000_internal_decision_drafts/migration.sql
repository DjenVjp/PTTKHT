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
