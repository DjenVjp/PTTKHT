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
