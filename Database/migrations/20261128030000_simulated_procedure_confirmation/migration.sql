BEGIN;

SET LOCAL search_path TO "public";

CREATE TABLE "procedure_draft_confirmations" (
    "record_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL,
    "snapshot" JSONB NOT NULL CHECK (jsonb_typeof("snapshot") = 'object'),
    CONSTRAINT "procedure_draft_confirmations_pkey" PRIMARY KEY ("record_id"),
    CONSTRAINT "procedure_draft_confirmations_record_id_revision_fkey"
        FOREIGN KEY ("record_id", "revision") REFERENCES "procedure_draft_revisions"("record_id", "revision")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "procedure_draft_confirmations_confirmed_by_fkey"
        FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- Both paths lock the Case before checking the confirmed revision.
CREATE FUNCTION "check_procedure_draft_confirmation"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    case_state "case_status";
BEGIN
    SELECT c.status INTO case_state
    FROM "proceeding_records" p JOIN "violation_cases" c ON c.id = p.case_id
    WHERE p.id = NEW.record_id
    FOR UPDATE OF c;

    IF EXISTS (SELECT 1 FROM "procedure_draft_confirmations" WHERE record_id = NEW.record_id) THEN
        RAISE EXCEPTION 'confirmed proceeding draft is immutable' USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'procedure_draft_confirmations' AND (
        case_state IS DISTINCT FROM 'UNDER_RESOLUTION' OR NOT EXISTS (
            SELECT 1 FROM "procedure_draft_revisions" r
            WHERE r.record_id = NEW.record_id AND r.revision = NEW.revision AND r.evidence_count > 0
              AND NOT EXISTS (
                  SELECT 1 FROM "procedure_draft_revisions" newer
                  WHERE newer.record_id = r.record_id AND newer.revision > r.revision
              )
        )
    ) THEN
        RAISE EXCEPTION 'confirmation requires the current proceeding draft with evidence' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "procedure_draft_confirmation_check"
BEFORE INSERT ON "procedure_draft_confirmations"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_confirmation"();

CREATE TRIGGER "procedure_draft_revision_unconfirmed_check"
BEFORE INSERT ON "procedure_draft_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_procedure_draft_confirmation"();

CREATE TRIGGER "procedure_draft_confirmations_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "procedure_draft_confirmations"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_proceeding_history"();

COMMIT;
