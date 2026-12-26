BEGIN;

CREATE FUNCTION v2_workflow_target() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(host(inet_server_addr()) = '127.0.0.1' AND inet_server_port() = 55460
    AND current_database() = 'quanlyphatnguoi_v2'
    AND current_user = 'qlpn_v2_app' AND session_user = 'qlpn_v2_app'
    AND current_schema() = 'public' AND current_setting('cluster_name') = 'qlpn-v2', false)
$$;

CREATE TABLE v2_workflow_staff (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  org_unit_id uuid NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_workflow_staff_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_workflow_cases (
  case_id uuid PRIMARY KEY REFERENCES violation_cases(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2_workflow_staff(user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_workflow_cases_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_decision_templates (
  id uuid PRIMARY KEY,
  org_unit_id uuid NOT NULL UNIQUE REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  title text NOT NULL,
  basis jsonb NOT NULL CHECK (basis->>'profile' = 'B0-CAR-SPEED-20261012'
    AND basis->>'status' = 'ACCEPTED_FOR_DEMO'),
  CONSTRAINT v2_decision_templates_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_citizens (
  id uuid PRIMARY KEY,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^DEMO-V2-[A-Z0-9-]{3,24}$'),
  display_name_mock text NOT NULL,
  org_unit_id uuid NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT v2_citizens_target CHECK (v2_workflow_target())
);
CREATE TABLE v2_citizen_case_links (
  case_id uuid PRIMARY KEY REFERENCES v2_workflow_cases(case_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  citizen_id uuid NOT NULL REFERENCES v2_citizens(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  record_id uuid NOT NULL REFERENCES procedure_draft_confirmations(record_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  linked_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  linked_at timestamptz(3) NOT NULL DEFAULT now(),
  case_version integer NOT NULL CHECK (case_version > 1),
  CONSTRAINT v2_citizen_case_links_target CHECK (v2_workflow_target())
);
CREATE INDEX v2_citizen_case_links_citizen_id_idx ON v2_citizen_case_links(citizen_id);

CREATE FUNCTION check_v2_citizen_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM v2_workflow_cases w
    JOIN v2_workflow_staff s ON s.user_id = w.staff_id
    JOIN violation_cases c ON c.id = w.case_id AND c.org_unit_id = s.org_unit_id
    JOIN v2_citizens citizen ON citizen.id = NEW.citizen_id AND citizen.org_unit_id = c.org_unit_id
    JOIN proceeding_records r ON r.case_id = c.id AND r.id = NEW.record_id
    JOIN procedure_draft_confirmations p ON p.record_id = r.id
    JOIN case_assignments a ON a.case_id = c.id AND a.duty = 'PROCESSOR'
      AND a.ended_at IS NULL AND a.assigned_to = NEW.linked_by
    WHERE w.case_id = NEW.case_id AND w.staff_id = NEW.linked_by
      AND c.status IN ('UNDER_RESOLUTION', 'AWAITING_COMPLIANCE') AND c.version = NEW.case_version
      AND p.snapshot->>'driverReference' = citizen.reference AND p.snapshot->>'driverNameMock' = citizen.display_name_mock
  ) THEN
    RAISE EXCEPTION 'V2 citizen link requires the confirmed driver and assigned staff' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER v2_citizen_link_guard BEFORE INSERT ON v2_citizen_case_links
FOR EACH ROW EXECUTE FUNCTION check_v2_citizen_link();
CREATE TRIGGER v2_citizen_link_history BEFORE UPDATE OR DELETE OR TRUNCATE ON v2_citizen_case_links
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();
CREATE TRIGGER v2_decision_template_history BEFORE UPDATE OR DELETE OR TRUNCATE ON v2_decision_templates
FOR EACH STATEMENT EXECUTE FUNCTION protect_proceeding_history();

ALTER TABLE demo_decision_issuances ALTER COLUMN rule_id DROP NOT NULL,
  ALTER COLUMN rule_revision DROP NOT NULL,
  ADD COLUMN v2_template_id uuid REFERENCES v2_decision_templates(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT demo_decision_basis_exclusive CHECK (
    (v2_template_id IS NULL AND rule_id IS NOT NULL AND rule_revision IS NOT NULL)
    OR (v2_template_id IS NOT NULL AND rule_id IS NULL AND rule_revision IS NULL AND v2_workflow_target())
  );

CREATE FUNCTION check_v2_demo_decision(p_decision uuid, p_template uuid, p_record uuid, p_issuer uuid, p_authority uuid)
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
      AND e.created_by_id = p_issuer AND c.plate_observed LIKE 'SIM-V2-%'
      AND c.vehicle_type_observed = 'CAR' AND c.occurred_at_snapshot = '2026-10-12 02:00:00+00'
  )
$$;

CREATE OR REPLACE FUNCTION check_b2_demo_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF v2_workflow_target() AND TG_TABLE_NAME = 'demo_decision_issuances' THEN
      IF NOT check_v2_demo_decision(NEW.decision_id, NEW.v2_template_id, NEW.record_id, NEW.issued_by, NEW.authority_id) THEN
        RAISE EXCEPTION 'invalid V2 demo issuance references' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;
    IF NOT b2_demo_qa_target() AND NOT (v2_workflow_target() AND TG_TABLE_NAME = 'demo_decision_deliveries') THEN
        RAISE EXCEPTION 'B2 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'demo_rule_verifications' THEN
      IF NOT EXISTS (
        SELECT 1 FROM penalty_rules p
        JOIN violation_cases c ON c.id = NEW.case_id AND c.org_unit_id = p.org_unit_id
        JOIN user_permissions g ON g.id = NEW.grant_id AND g.user_id = NEW.reviewer_id
            AND g.org_unit_id = p.org_unit_id AND g.permission_code = 'LEGAL_REVIEW'
        JOIN user_roles r ON r.id = NEW.approver_id AND r.user_id = NEW.reviewer_id
            AND r.org_unit_id = p.org_unit_id AND r.role_code = 'APPROVER'
        WHERE p.id = NEW.rule_id AND p.current_revision = NEW.revision AND p.archived_at IS NULL
          AND p.created_by <> NEW.reviewer_id AND NOT EXISTS (
              SELECT 1 FROM penalty_rule_revisions v WHERE v.rule_id = p.id AND v.saved_by = NEW.reviewer_id
          )
    ) THEN
        RAISE EXCEPTION 'invalid B2 rule verification' USING ERRCODE = '23514';
      END IF;
    ELSIF TG_TABLE_NAME = 'demo_decision_issuances' THEN
      IF NOT EXISTS (
        SELECT 1 FROM sanction_decisions d
        JOIN sanction_decision_revisions r ON r.decision_id = d.id AND r.revision = d.submitted_revision
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'UNDER_RESOLUTION'
        JOIN procedure_draft_confirmations b ON b.record_id = r.proceeding_record_id AND b.revision = r.proceeding_revision
        JOIN demo_rule_verifications v ON v.rule_id = NEW.rule_id AND v.revision = NEW.rule_revision AND v.case_id = d.case_id
        JOIN penalty_rules p ON p.id = v.rule_id AND p.current_revision = v.revision AND p.archived_at IS NULL
        WHERE d.id = NEW.decision_id AND d.status::text = 'PENDING_APPROVAL' AND b.record_id = NEW.record_id
    ) THEN
        RAISE EXCEPTION 'invalid B2 issuance references' USING ERRCODE = '23514';
      END IF;
    ELSE
      IF NOT EXISTS (
        SELECT 1 FROM demo_decision_issuances i JOIN sanction_decisions d ON d.id = i.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE i.decision_id = NEW.decision_id AND d.status::text = 'ISSUED'
          AND (NOT v2_workflow_target() OR i.v2_template_id IS NOT NULL)
          AND NEW.delivered_by = i.issued_by AND NEW.received_at >= i.issued_at
    ) THEN
        RAISE EXCEPTION 'invalid B2 delivery' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_sanction_decision_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status::text = 'ISSUED' THEN
        IF TG_OP = 'UPDATE' AND OLD.status::text = 'PENDING_APPROVAL'
            AND (b2_demo_qa_target() OR v2_workflow_target()) AND NEW.submitted_revision IS NOT NULL
            AND (to_jsonb(NEW) - ARRAY['status', 'version']) = (to_jsonb(OLD) - ARRAY['status', 'version'])
            AND NEW.version = OLD.version + 1
            AND EXISTS (SELECT 1 FROM demo_decision_issuances i WHERE i.decision_id = NEW.id
                AND (NOT v2_workflow_target() OR i.v2_template_id IS NOT NULL)) THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'INSERT' THEN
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

COMMIT;
