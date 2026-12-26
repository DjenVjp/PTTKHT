BEGIN;

SET LOCAL search_path TO "public";

CREATE TYPE "draft_basis_status" AS ENUM ('UNVERIFIED');

CREATE TABLE "procedure_draft_revisions" (
    "record_id" UUID NOT NULL REFERENCES "proceeding_records"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "case_version" INTEGER NOT NULL CHECK ("case_version" > 0),
    "content" VARCHAR(2000) NOT NULL CHECK (length(btrim("content")) > 0),
    "work_details" VARCHAR(800),
    "notes" VARCHAR(800),
    "basis_source" VARCHAR(300),
    "basis_status" "draft_basis_status",
    "evidence_count" INTEGER NOT NULL CHECK ("evidence_count" BETWEEN 0 AND 8),
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "saved_by" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_revisions_pkey" PRIMARY KEY ("record_id", "revision"),
    CONSTRAINT "procedure_draft_basis_shape" CHECK (
        ("basis_source" IS NULL AND "basis_status" IS NULL)
        OR ("basis_source" IS NOT NULL AND length(btrim("basis_source")) > 0 AND "basis_status" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "procedure_draft_revisions_record_id_case_version_key"
    ON "procedure_draft_revisions"("record_id", "case_version");

CREATE TABLE "procedure_draft_evidence" (
    "record_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "evidence_id" UUID NOT NULL REFERENCES "evidence_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_evidence_pkey" PRIMARY KEY ("record_id", "revision", "evidence_id"),
    CONSTRAINT "procedure_draft_evidence_record_id_revision_fkey"
        FOREIGN KEY ("record_id", "revision") REFERENCES "procedure_draft_revisions"("record_id", "revision")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "procedure_draft_evidence_evidence_id_idx" ON "procedure_draft_evidence"("evidence_id");

CREATE FUNCTION "check_procedure_draft_revision"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "proceeding_records" p JOIN "violation_cases" c ON c.id = p.case_id
        WHERE p.id = NEW.record_id AND p.kind = 'PROCEDURE_DRAFT'
          AND c.status = 'UNDER_RESOLUTION' AND c.version = NEW.case_version
    ) OR NEW.revision <> COALESCE((
        SELECT max(r.revision) FROM "procedure_draft_revisions" r WHERE r.record_id = NEW.record_id
    ), 0) + 1 THEN
        RAISE EXCEPTION 'invalid internal procedure draft revision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_revision_check"
BEFORE INSERT ON "procedure_draft_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_revision"();

CREATE FUNCTION "check_procedure_draft_evidence"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM "proceeding_records" p
        JOIN "violation_cases" c ON c.id = p.case_id
        JOIN "verifications" v ON v.event_id = c.event_id AND v.revision = c.verification_revision
        JOIN "evidence_files" e ON e.event_id = c.event_id AND e.revision <= v.evidence_revision
        WHERE p.id = NEW.record_id AND e.id = NEW.evidence_id
    ) THEN
        RAISE EXCEPTION 'draft evidence must belong to the verified case' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_evidence_scope_check"
BEFORE INSERT ON "procedure_draft_evidence"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_evidence"();

-- Freeze the complete set of links at commit while allowing nested inserts in the same transaction.
CREATE FUNCTION "check_procedure_draft_link_count"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF (
        SELECT count(*) FROM "procedure_draft_evidence" e
        WHERE e.record_id = NEW.record_id AND e.revision = NEW.revision
    ) <> (
        SELECT r.evidence_count FROM "procedure_draft_revisions" r
        WHERE r.record_id = NEW.record_id AND r.revision = NEW.revision
    ) THEN
        RAISE EXCEPTION 'incomplete or changed draft evidence snapshot' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "procedure_draft_revision_links_check"
AFTER INSERT ON "procedure_draft_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_link_count"();

CREATE CONSTRAINT TRIGGER "procedure_draft_evidence_links_check"
AFTER INSERT ON "procedure_draft_evidence" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_link_count"();

CREATE TRIGGER "procedure_draft_revisions_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_revisions"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

CREATE TRIGGER "procedure_draft_evidence_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_evidence"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;
