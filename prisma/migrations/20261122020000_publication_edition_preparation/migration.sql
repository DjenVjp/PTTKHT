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
