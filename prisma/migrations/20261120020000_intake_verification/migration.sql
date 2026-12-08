BEGIN;

SET LOCAL search_path TO "public";

-- CreateEnum
CREATE TYPE "camera_event_status" AS ENUM ('RECEIVED', 'VERIFYING', 'NEEDS_CORRECTION', 'VERIFIED', 'REJECTED', 'DUPLICATE', 'REOPENED_FOR_VERIFICATION');

-- CreateEnum
CREATE TYPE "verification_result" AS ENUM ('VERIFIED', 'NEEDS_CORRECTION', 'REJECTED', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "observed_vehicle_type" AS ENUM ('CAR', 'MOTORCYCLE', 'OTHER', 'UNKNOWN');

-- CreateTable
CREATE TABLE "camera_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "location_mock" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "org_unit_id" UUID NOT NULL,

    CONSTRAINT "camera_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "camera_source_id" UUID NOT NULL,
    "org_unit_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "source_event_key" TEXT,
    "plate_observed" TEXT NOT NULL,
    "plate_normalized" TEXT NOT NULL,
    "vehicle_type_observed" "observed_vehicle_type" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "detected_at" TIMESTAMPTZ(3) NOT NULL,
    "location_text" TEXT NOT NULL,
    "location_key" TEXT NOT NULL,
    "missing_evidence_reason" TEXT,
    "source_type" "source_type" NOT NULL DEFAULT 'SIMULATED',
    "status" "camera_event_status" NOT NULL DEFAULT 'RECEIVED',
    "duplicate_of_event_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "intake_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "camera_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "captured_at" TIMESTAMPTZ(3) NOT NULL,
    "revision" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "violation_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "violation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "suspected_violation_type_id" UUID,
    "revision" INTEGER NOT NULL,
    "evidence_revision" INTEGER NOT NULL,
    "result" "verification_result" NOT NULL,
    "reason" TEXT NOT NULL,
    "duplicate_resolution_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "camera_sources_code_key" ON "camera_sources"("code");

-- CreateIndex
CREATE INDEX "camera_sources_org_unit_id_idx" ON "camera_sources"("org_unit_id");

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_detected_at_id_idx" ON "camera_events"("org_unit_id", "detected_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_status_detected_at_idx" ON "camera_events"("org_unit_id", "status", "detected_at" DESC);

-- CreateIndex
CREATE INDEX "camera_events_org_unit_id_plate_normalized_location_key_occ_idx" ON "camera_events"("org_unit_id", "plate_normalized", "location_key", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "camera_events_camera_source_id_source_event_key_key" ON "camera_events"("camera_source_id", "source_event_key");

-- CreateIndex
CREATE UNIQUE INDEX "camera_events_created_by_id_idempotency_key_key" ON "camera_events"("created_by_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_files_storage_key_key" ON "evidence_files"("storage_key");

-- CreateIndex
CREATE INDEX "evidence_files_sha256_idx" ON "evidence_files"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_files_event_id_revision_key" ON "evidence_files"("event_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "violation_types_code_key" ON "violation_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "verifications_event_id_revision_key" ON "verifications"("event_id", "revision");

-- AddForeignKey
ALTER TABLE "camera_sources" ADD CONSTRAINT "camera_sources_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_camera_source_id_fkey" FOREIGN KEY ("camera_source_id") REFERENCES "camera_sources"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_org_unit_id_fkey" FOREIGN KEY ("org_unit_id") REFERENCES "org_units"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "camera_events" ADD CONSTRAINT "camera_events_duplicate_of_event_id_fkey" FOREIGN KEY ("duplicate_of_event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "camera_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_suspected_violation_type_id_fkey" FOREIGN KEY ("suspected_violation_type_id") REFERENCES "violation_types"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "camera_events"
    ADD CONSTRAINT "camera_events_time_order_check" CHECK ("detected_at" >= "occurred_at"),
    ADD CONSTRAINT "camera_events_duplicate_link_check" CHECK (
        ("status" = 'DUPLICATE') = ("duplicate_of_event_id" IS NOT NULL)
        AND "duplicate_of_event_id" IS DISTINCT FROM "id"
    );

ALTER TABLE "evidence_files"
    ADD CONSTRAINT "evidence_files_image_check" CHECK (
        "size_bytes" BETWEEN 1 AND 5242880 AND "sha256" ~ '^[0-9a-f]{64}$'
        AND "storage_key" ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$'
        AND (("mime" = 'image/png' AND right("storage_key", 4) = '.png')
          OR ("mime" = 'image/jpeg' AND right("storage_key", 4) = '.jpg'))
    );

ALTER TABLE "verifications"
    ADD CONSTRAINT "verifications_revision_check" CHECK (
        "revision" > 0 AND "evidence_revision" >= 0 AND length(btrim("reason")) > 0
        AND ("result" = 'VERIFIED') = ("suspected_violation_type_id" IS NOT NULL)
    );

CREATE FUNCTION "reject_verification_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'verifications is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "verifications_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "verifications"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_verification_mutation"();

COMMIT;
