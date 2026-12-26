BEGIN;

-- CreateEnum
CREATE TYPE "legal_rule_status" AS ENUM ('PENDING_REVIEW');

-- CreateEnum
CREATE TYPE "legal_review_outcome" AS ENUM ('REVIEWED_INTERNAL', 'NEEDS_CHANGES');

-- CreateEnum
CREATE TYPE "penalty_rule_command" AS ENUM ('CREATE', 'EDIT', 'REVIEW', 'ARCHIVE');

-- CreateTable
CREATE TABLE "penalty_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_unit_id" UUID NOT NULL,
    "review_status" "legal_rule_status" NOT NULL DEFAULT 'PENDING_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "archive_reason" VARCHAR(500),
    "replacement_id" UUID,

    CONSTRAINT "penalty_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "penalty_rules_versions" CHECK ("current_revision" >= 1 AND "version" >= "current_revision"),
    CONSTRAINT "penalty_rules_archive_shape" CHECK (
        ("archived_at" IS NULL AND "archived_by" IS NULL AND "archive_reason" IS NULL AND "replacement_id" IS NULL)
        OR ("archived_at" IS NOT NULL AND "archived_by" IS NOT NULL AND "archive_reason" IS NOT NULL
            AND btrim("archive_reason") <> '' AND "replacement_id" IS DISTINCT FROM "id")
    )
);

-- CreateTable
CREATE TABLE "penalty_rule_revisions" (
    "rule_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "document_code" VARCHAR(120) NOT NULL,
    "citation" VARCHAR(240) NOT NULL,
    "source_url" VARCHAR(500) NOT NULL,
    "notes" VARCHAR(800),
    "reason" VARCHAR(500) NOT NULL,
    "saved_by" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "penalty_rule_revisions_pkey" PRIMARY KEY ("rule_id","revision")
);

-- CreateTable
CREATE TABLE "penalty_rule_reviews" (
    "rule_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "outcome" "legal_review_outcome" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "reviewed_by" UUID NOT NULL,
    "reviewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "penalty_rule_reviews_pkey" PRIMARY KEY ("rule_id","revision")
);

-- CreateTable
CREATE TABLE "penalty_rule_receipts" (
    "actor_id" UUID NOT NULL,
    "command" "penalty_rule_command" NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "rule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "penalty_rule_receipts_pkey" PRIMARY KEY ("actor_id","command","key")
);

-- CreateIndex
CREATE INDEX "penalty_rules_org_unit_id_created_at_id_idx" ON "penalty_rules"("org_unit_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "penalty_rules_org_unit_id_id_key" ON "penalty_rules"("org_unit_id", "id");

-- CreateIndex
CREATE INDEX "penalty_rule_revisions_rule_id_saved_by_idx" ON "penalty_rule_revisions"("rule_id", "saved_by");

-- CreateIndex
CREATE INDEX "penalty_rule_receipts_rule_id_idx" ON "penalty_rule_receipts"("rule_id");

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_archived_by_fkey" FOREIGN KEY ("archived_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_id_current_revision_fkey" FOREIGN KEY ("id", "current_revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "penalty_rules" ADD CONSTRAINT "penalty_rules_org_unit_id_replacement_id_fkey" FOREIGN KEY ("org_unit_id", "replacement_id") REFERENCES "penalty_rules"("org_unit_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_revisions" ADD CONSTRAINT "penalty_rule_revisions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "penalty_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_revisions" ADD CONSTRAINT "penalty_rule_revisions_saved_by_fkey" FOREIGN KEY ("saved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_reviews" ADD CONSTRAINT "penalty_rule_reviews_rule_id_revision_fkey" FOREIGN KEY ("rule_id", "revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_reviews" ADD CONSTRAINT "penalty_rule_reviews_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "penalty_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "penalty_rule_receipts" ADD CONSTRAINT "penalty_rule_receipts_rule_id_revision_fkey" FOREIGN KEY ("rule_id", "revision") REFERENCES "penalty_rule_revisions"("rule_id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION guard_penalty_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'legal catalog entries cannot be deleted' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.version <> 1 OR NEW.current_revision <> 1 OR NEW.archived_at IS NOT NULL THEN
            RAISE EXCEPTION 'legal catalog entries start open at revision 1' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.archived_at IS NOT NULL OR NEW.id <> OLD.id OR NEW.org_unit_id <> OLD.org_unit_id
        OR NEW.created_at <> OLD.created_at OR NEW.created_by <> OLD.created_by
        OR NEW.version <> OLD.version + 1
        OR NEW.current_revision NOT IN (OLD.current_revision, OLD.current_revision + 1)
        OR (NEW.archived_at IS NOT NULL AND NEW.current_revision <> OLD.current_revision) THEN
        RAISE EXCEPTION 'invalid legal catalog change' USING ERRCODE = '23514';
    END IF;
    -- An edge is added once, from the row being archived to a still-open row.
    -- The target lock prevents two concurrent archives from creating a cycle.
    IF NEW.replacement_id IS NOT NULL THEN
        PERFORM id FROM penalty_rules WHERE id = NEW.replacement_id AND org_unit_id = NEW.org_unit_id
            AND archived_at IS NULL AND id <> NEW.id FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'replacement must be open in the same unit' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER penalty_rules_guard BEFORE INSERT OR UPDATE OR DELETE ON penalty_rules
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule();

CREATE FUNCTION guard_penalty_rule_history_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    entry penalty_rules%ROWTYPE;
BEGIN
    SELECT * INTO entry FROM penalty_rules WHERE id = NEW.rule_id FOR UPDATE;
    IF NOT FOUND OR entry.archived_at IS NOT NULL OR NEW.revision <> entry.current_revision THEN
        RAISE EXCEPTION 'history requires the current revision of an open legal catalog entry' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'penalty_rule_reviews' THEN
        IF entry.created_by = NEW.reviewed_by OR EXISTS (
            SELECT 1 FROM penalty_rule_revisions WHERE rule_id = NEW.rule_id AND saved_by = NEW.reviewed_by
        ) THEN
            RAISE EXCEPTION 'legal catalog contributors cannot review their own entries' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER penalty_rule_revisions_guard BEFORE INSERT ON penalty_rule_revisions
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule_history_insert();
CREATE TRIGGER penalty_rule_reviews_guard BEFORE INSERT ON penalty_rule_reviews
    FOR EACH ROW EXECUTE FUNCTION guard_penalty_rule_history_insert();

CREATE FUNCTION reject_penalty_rule_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'legal catalog history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER penalty_rule_revisions_append_only BEFORE UPDATE OR DELETE ON penalty_rule_revisions
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_reviews_append_only BEFORE UPDATE OR DELETE ON penalty_rule_reviews
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_receipts_append_only BEFORE UPDATE OR DELETE ON penalty_rule_receipts
    FOR EACH ROW EXECUTE FUNCTION reject_penalty_rule_history_change();

CREATE TRIGGER penalty_rules_no_truncate BEFORE TRUNCATE ON penalty_rules
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_revisions_no_truncate BEFORE TRUNCATE ON penalty_rule_revisions
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_reviews_no_truncate BEFORE TRUNCATE ON penalty_rule_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();
CREATE TRIGGER penalty_rule_receipts_no_truncate BEFORE TRUNCATE ON penalty_rule_receipts
    FOR EACH STATEMENT EXECUTE FUNCTION reject_penalty_rule_history_change();

COMMIT;
