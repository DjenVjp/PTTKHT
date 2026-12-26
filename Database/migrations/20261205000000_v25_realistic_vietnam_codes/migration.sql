BEGIN;

CREATE OR REPLACE FUNCTION check_v2_demo_decision(p_decision uuid, p_template uuid, p_record uuid, p_issuer uuid, p_authority uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM sanction_decisions d
    JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
    JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
    JOIN camera_events e ON e.id = c.event_id AND e.org_unit_id = c.org_unit_id
    JOIN camera_sources cs ON cs.id = e.camera_source_id AND cs.code = 'V2-B0' AND cs.source_type = 'SIMULATED'
    JOIN violation_types v ON v.id = c.violation_type_id AND v.code = 'DEMO-B2-SPEED'
    JOIN v2_workflow_cases w ON w.case_id = c.id AND w.staff_id = p_issuer
    JOIN v2_workflow_staff s ON s.user_id = w.staff_id AND s.org_unit_id = c.org_unit_id
    JOIN v2_decision_templates t ON t.id = p_template AND t.org_unit_id = c.org_unit_id
    JOIN case_assignments a ON a.case_id = c.id AND a.duty = 'APPROVER' AND a.ended_at IS NULL AND a.assigned_to = s.user_id
    JOIN user_roles g ON g.user_id = s.user_id AND g.org_unit_id = s.org_unit_id
      AND g.role_code = 'APPROVER' AND g.authority_profile_id = p_authority
    JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
    WHERE d.id = p_decision AND d.status = 'PENDING_APPROVAL' AND d.source_type = 'SIMULATED'
      AND b.record_id = p_record AND c.source_type = 'SIMULATED' AND e.source_type = 'SIMULATED'
      AND e.created_by_id = p_issuer
      AND (
        c.plate_observed LIKE 'SIM-V2-%'
        OR (
          c.plate_normalized ~ '^[1-9][0-9][A-Z][0-9]{4,5}$'
          AND substr(c.plate_normalized, 1, 2) NOT IN ('10', '13', '42', '44', '45', '46', '87', '91', '96')
        )
      )
      AND c.vehicle_type_observed = 'CAR' AND c.occurred_at_snapshot = '2026-10-12 02:00:00+00'
  )
$$;

ALTER TABLE "delivery_attempts"
  DROP CONSTRAINT "delivery_attempts_final_outcome_check",
  ADD CONSTRAINT "delivery_attempts_final_outcome_check" CHECK (
    "result_at" >= "attempted_at"
    AND ("receipt_reference_mock" IS NULL OR "receipt_reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$')
    AND (
      ("status" = 'FAILED' AND length(btrim(coalesce("failure_reason", ''))) BETWEEN 1 AND 500)
      OR ("status" = 'SUCCESS' AND "failure_reason" IS NULL AND "receipt_reference_mock" IS NOT NULL)
    )
  );

ALTER TABLE "proceeding_records"
  DROP CONSTRAINT "proceeding_record_shape",
  ADD CONSTRAINT "proceeding_record_shape" CHECK (
    "reference_mock" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$' AND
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
    AND "receipt_code" ~ '^(?:DEMO-[A-Z0-9-]{3,40}|(?:TB|LH|BB|BL|QD|ND)-AH-[A-Z0-9-]{2,38})$'
    AND length(btrim("notes")) > 0
  );

ALTER TABLE "v2_citizens"
  DROP CONSTRAINT IF EXISTS "v2_citizens_reference_check",
  ADD CONSTRAINT "v2_citizens_reference_check" CHECK (
    "reference" ~ '^(?:DEMO-V2-[A-Z0-9-]{3,24}|ND-AH-[A-Z0-9-]{2,26})$'
  );

ALTER TABLE "notices"
  ALTER COLUMN "notice_number" SET DEFAULT ('TB-AH-'::text || nextval('notice_number_seq'::regclass));

COMMIT;
