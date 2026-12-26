BEGIN;

CREATE TYPE "publication_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL');
CREATE TYPE "publication_command" AS ENUM ('CREATE_PUBLICATION', 'EDIT_PUBLICATION', 'SUBMIT_PUBLICATION');

CREATE TABLE "publications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    "case_id" UUID NOT NULL,
    "status" "publication_status" NOT NULL DEFAULT 'DRAFT',
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by" UUID,
    CONSTRAINT "publications_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "violation_cases"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publications_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_submission_shape" CHECK (
        "row_version" > 0 AND (
            ("status" = 'DRAFT' AND "submitted_at" IS NULL AND "submitted_by" IS NULL)
            OR ("status" = 'PENDING_APPROVAL' AND "row_version" > 1 AND "submitted_at" IS NOT NULL AND "submitted_by" IS NOT NULL)
        )
    )
);
CREATE UNIQUE INDEX "publications_case_id_key" ON "publications"("case_id");

CREATE TABLE "publication_revisions" (
    "publication_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "schema_version" INTEGER NOT NULL DEFAULT 1 CHECK ("schema_version" = 1),
    "source_revision" INTEGER NOT NULL CHECK ("source_revision" > 0),
    "vehicle_type" "observed_vehicle_type",
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,
    PRIMARY KEY ("publication_id", "revision"),
    CONSTRAINT "publication_revisions_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_revisions_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "publication_command_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "publication_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
    "publication_id" UUID NOT NULL,
    "status" "publication_status" NOT NULL,
    "row_version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    PRIMARY KEY ("actor_id", "command", "key"),
    CONSTRAINT "publication_command_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_command_receipts_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "publication_receipt_shape" CHECK ("revision" > 0 AND (
        ("command" = 'SUBMIT_PUBLICATION' AND "status" = 'PENDING_APPROVAL' AND "row_version" = "revision" + 1)
        OR ("command" <> 'SUBMIT_PUBLICATION' AND "status" = 'DRAFT' AND "row_version" = "revision")
    ))
);
CREATE INDEX "publication_command_receipts_publication_id_idx" ON "publication_command_receipts"("publication_id");

CREATE FUNCTION "protect_publication_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Publication history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "publication_revisions_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "publication_revisions"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE TRIGGER "publication_receipts_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "publication_command_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE TRIGGER "publications_no_delete"
BEFORE DELETE OR TRUNCATE ON "publications"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_publication_history"();

CREATE FUNCTION "check_publication_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'DRAFT' OR NEW.id <> OLD.id OR NEW.case_id <> OLD.case_id
       OR NEW.row_version <> OLD.row_version + 1 THEN
        RAISE EXCEPTION 'Publication update requires an active draft and the next version' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "publication_update_check"
BEFORE UPDATE ON "publications"
FOR EACH ROW EXECUTE FUNCTION "check_publication_update"();

CREATE FUNCTION "check_publication_revision_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM "publications" WHERE id = NEW.publication_id AND status = 'DRAFT' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Publication revision requires an active draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "publication_revision_insert_check"
BEFORE INSERT ON "publication_revisions"
FOR EACH ROW EXECUTE FUNCTION "check_publication_revision_insert"();

COMMIT;
