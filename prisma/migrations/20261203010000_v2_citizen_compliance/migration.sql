BEGIN;

ALTER TABLE v2_citizens ADD COLUMN user_id uuid UNIQUE REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION check_v2_citizen_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference OR NEW.display_name_mock <> OLD.display_name_mock
            OR NEW.org_unit_id <> OLD.org_unit_id OR (OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id)
        THEN
            RAISE EXCEPTION 'V2 citizen identity is immutable' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.org_unit_id = NEW.org_unit_id
            AND u.source_type = 'SIMULATED' AND u.display_name_mock = NEW.display_name_mock
            AND NOT EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id)
    ) THEN
        RAISE EXCEPTION 'V2 citizen requires a separate simulated account' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER v2_citizen_account_guard BEFORE INSERT OR UPDATE ON v2_citizens
FOR EACH ROW EXECUTE FUNCTION check_v2_citizen_account();

CREATE FUNCTION v2_compliance_subject(p_decision uuid, p_citizen_user uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM sanction_decisions d
        JOIN demo_decision_issuances i ON i.decision_id = d.id AND i.v2_template_id IS NOT NULL
        JOIN demo_decision_deliveries delivery ON delivery.decision_id = d.id
        JOIN violation_cases c ON c.id = d.case_id AND c.source_type = 'SIMULATED'
        JOIN org_units o ON o.id = c.org_unit_id AND o.active AND o.source_type = 'SIMULATED'
        JOIN v2_citizen_case_links l ON l.case_id = c.id AND l.record_id = i.record_id
        JOIN v2_citizens person ON person.id = l.citizen_id AND person.org_unit_id = c.org_unit_id
        JOIN users u ON u.id = person.user_id AND u.org_unit_id = c.org_unit_id
            AND u.active AND u.locked_at IS NULL AND u.source_type = 'SIMULATED'
        WHERE d.id = p_decision AND d.source_type = 'SIMULATED' AND u.id = p_citizen_user
            AND i.snapshot->>'driverReference' = person.reference AND i.snapshot->>'driverNameMock' = person.display_name_mock
            AND delivery.snapshot->>'driverReference' = person.reference
            AND delivery.snapshot->>'driverNameMock' = person.display_name_mock
            AND NOT EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id)
    )
$$;

CREATE FUNCTION v2_compliance_approver(p_case uuid, p_user uuid, p_ended_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM v2_workflow_cases w
        JOIN v2_workflow_staff s ON s.user_id = w.staff_id
        JOIN violation_cases c ON c.id = w.case_id AND c.org_unit_id = s.org_unit_id
        JOIN org_units o ON o.id = c.org_unit_id AND o.active
        JOIN users u ON u.id = s.user_id AND u.org_unit_id = c.org_unit_id AND u.active AND u.locked_at IS NULL
        JOIN case_assignments a ON a.case_id = c.id AND a.assigned_to = u.id AND a.duty = 'APPROVER'
            AND a.ended_at IS NOT DISTINCT FROM p_ended_at
        JOIN user_roles g ON g.user_id = u.id AND g.org_unit_id = c.org_unit_id AND g.role_code = 'APPROVER'
        JOIN authority_profiles p ON p.id = g.authority_profile_id AND p.source_type = 'SIMULATED'
            AND 'ISSUE_DECISION' = ANY(p.permitted_actions) AND p.scope_conditions->'orgUnitIds' ? c.org_unit_id::text
            AND p.effective_from <= statement_timestamp() AND (p.effective_to IS NULL OR p.effective_to > statement_timestamp())
        WHERE w.case_id = p_case AND w.staff_id = p_user
    )
$$;

CREATE OR REPLACE FUNCTION check_b3_compliance_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT b2_demo_qa_target() AND NOT v2_workflow_target() THEN
        RAISE EXCEPTION 'B3 requires the isolated QA target' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'compliance_records' THEN
        IF EXISTS (
            SELECT 1 FROM sanction_decisions d
            JOIN violation_cases c ON c.id = d.case_id
            JOIN demo_decision_issuances i ON i.decision_id = d.id
            JOIN demo_decision_deliveries l ON l.decision_id = d.id
            WHERE d.id = NEW.decision_id AND d.status::text = 'ISSUED' AND c.status = 'AWAITING_COMPLIANCE'
                AND d.source_type = 'SIMULATED' AND c.source_type = 'SIMULATED'
                AND (i.snapshot->'basis'->>'obligation') = 'FINE_ONLY'
                AND i.snapshot->'fineAmount' = to_jsonb(NEW.paid_amount)
                AND (NOT v2_workflow_target() OR (NEW.revision = 1 AND v2_compliance_subject(d.id, NEW.recorded_by)))
                AND (l.snapshot->'receiptConfirmed') = 'true'::jsonb
                AND NEW.paid_at BETWEEN l.received_at AND (l.snapshot->>'dueAt')::timestamptz
                AND NEW.revision = 1 + coalesce((
                    SELECT max(r.revision) FROM compliance_records r WHERE r.decision_id = d.id
                ), 0)
                AND NOT EXISTS (
                    SELECT 1 FROM compliance_records r JOIN compliance_reviews v ON v.record_id = r.id
                    WHERE r.decision_id = d.id AND v.outcome = 'VERIFIED'
                )
        ) THEN RETURN NEW;
        END IF;
    ELSIF EXISTS (
        SELECT 1 FROM compliance_records r JOIN sanction_decisions d ON d.id = r.decision_id
        JOIN violation_cases c ON c.id = d.case_id AND c.status = 'AWAITING_COMPLIANCE'
        WHERE r.id = NEW.record_id AND d.status::text = 'ISSUED'
            AND NEW.reviewed_by <> r.recorded_by AND NEW.reviewed_at >= r.recorded_at
            AND (NOT v2_workflow_target() OR (NEW.outcome = 'VERIFIED'
                AND v2_compliance_subject(d.id, r.recorded_by)
                AND v2_compliance_approver(c.id, NEW.reviewed_by, NULL)))
            AND NOT EXISTS (
                SELECT 1 FROM compliance_records later WHERE later.decision_id = d.id AND later.revision > r.revision
            )
    ) THEN RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invalid simulated compliance' USING ERRCODE = '23514';
END;
$$;

CREATE OR REPLACE FUNCTION check_b3_complied_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NOT b2_demo_qa_target() AND NOT v2_workflow_target()) OR OLD.status <> 'AWAITING_COMPLIANCE'
        OR NEW.closed_at IS NULL OR NEW.version <> OLD.version + 1
        OR EXISTS (SELECT 1 FROM case_assignments a WHERE a.case_id = NEW.id AND a.ended_at IS NULL)
        OR EXISTS (SELECT 1 FROM publication_editions e WHERE e.case_id = NEW.id AND e.status = 'PUBLISHED')
        OR NOT EXISTS (
            SELECT 1 FROM case_command_receipts k
            JOIN compliance_records r ON r.id = k.result_compliance_id
            JOIN compliance_reviews v ON v.record_id = r.id AND v.outcome = 'VERIFIED'
            JOIN sanction_decisions d ON d.id = r.decision_id AND d.status::text = 'ISSUED' AND d.case_id = NEW.id
            WHERE k.case_id = NEW.id AND k.command::text = 'CLOSE_COMPLIED' AND k.result_version = NEW.version
                AND (NOT v2_workflow_target() OR (v2_compliance_subject(d.id, r.recorded_by)
                    AND v2_compliance_approver(NEW.id, k.actor_id, NEW.closed_at)))
        )
    THEN
        RAISE EXCEPTION 'Invalid simulated complied closure' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

COMMIT;
