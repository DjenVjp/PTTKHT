BEGIN;

ALTER TABLE "delivery_attempts"
  DROP CONSTRAINT "delivery_attempts_final_outcome_check",
  ADD CONSTRAINT "delivery_attempts_final_outcome_check" CHECK (
    "result_at" >= "attempted_at"
    AND ("receipt_reference_mock" IS NULL OR "receipt_reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$')
    AND (
      ("status" = 'FAILED' AND length(btrim(coalesce("failure_reason", ''))) BETWEEN 1 AND 500)
      OR ("status" = 'SUCCESS' AND "failure_reason" IS NULL AND "receipt_reference_mock" IS NOT NULL)
    )
  );

ALTER TABLE "proceeding_records"
  DROP CONSTRAINT "proceeding_record_shape",
  ADD CONSTRAINT "proceeding_record_shape" CHECK (
    "reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$' AND
    CASE "kind"::text
      WHEN 'NO_PENALTY_PROPOSAL' THEN
        "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL
        AND "procedure_code" IS NULL AND coalesce("basis_code", '') = 'VEHICLE_MISIDENTIFIED'
        AND length(btrim(coalesce("proposal_reason", ''))) BETWEEN 1 AND 500
        AND "evidence_id" IS NOT NULL AND "proposal_version" IS NOT NULL AND "proposal_version" > 1
      ELSE
        "basis_code" IS NULL AND "proposal_reason" IS NULL AND "evidence_id" IS NULL AND "proposal_version" IS NULL
        AND (
          ("kind" = 'CONTACT' AND "contact_channel" IS NOT NULL AND "contact_outcome" IS NOT NULL
            AND "delivery_attempt_id" IS NOT NULL AND "procedure_code" IS NULL)
          OR ("kind" = 'PROCEDURE_DRAFT' AND "procedure_code" IS NOT NULL
            AND "contact_channel" IS NULL AND "contact_outcome" IS NULL AND "delivery_attempt_id" IS NULL)
        )
    END
  );

ALTER TABLE "compliance_records"
  DROP CONSTRAINT "compliance_record_shape",
  ADD CONSTRAINT "compliance_record_shape" CHECK (
    "revision" > 0 AND "paid_amount" > 0 AND "paid_at" <= "recorded_at"
    AND "receipt_code" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-HN-[A-Z0-9-]{2,38})$'
    AND length(btrim("notes")) > 0
  );

ALTER TABLE "v2_citizens"
  DROP CONSTRAINT IF EXISTS "v2_citizens_reference_check",
  ADD CONSTRAINT "v2_citizens_reference_check" CHECK (
    "reference" ~ '^(?:DEMO-V2-[A-Z0-9-]{3,24}|ND-HN-[A-Z0-9-]{2,26})$'
  );

ALTER TABLE "notices"
  ALTER COLUMN "notice_number" SET DEFAULT ('TB-HN-'::text || nextval('notice_number_seq'::regclass));

COMMIT;
