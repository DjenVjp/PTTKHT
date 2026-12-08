BEGIN;

CREATE TABLE public.legal_review_deployment (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    deployment_id uuid NOT NULL UNIQUE,
    activation_key text NOT NULL CHECK (length(activation_key) BETWEEN 40 AND 128)
);

CREATE TABLE public.legal_review_operators (
    login_role text PRIMARY KEY,
    operator_ref text NOT NULL UNIQUE,
    user_id uuid,
    org_unit_id uuid NOT NULL
);

CREATE TABLE public.legal_review_approvals (
    id uuid PRIMARY KEY,
    deployment_id uuid NOT NULL,
    user_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    approver_id uuid NOT NULL,
    operator_ref text NOT NULL,
    reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
    approved_at timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TABLE public.legal_review_authorizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_id uuid NOT NULL UNIQUE REFERENCES public.legal_review_approvals(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    deployment_id uuid NOT NULL,
    user_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    approver_id uuid NOT NULL,
    grant_id uuid NOT NULL UNIQUE,
    operator_ref text NOT NULL,
    reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
    granted_at timestamptz(3) NOT NULL DEFAULT now(),
    ended_at timestamptz(3),
    ended_by text,
    end_reason varchar(500),
    end_cause text,
    CHECK (
        (ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL AND end_cause IS NULL)
        OR (ended_at IS NOT NULL AND ended_at >= granted_at AND ended_by IS NOT NULL
            AND end_reason IS NOT NULL AND btrim(end_reason) <> '' AND end_cause IS NOT NULL
            AND end_cause IN ('REVOKED', 'APPROVER_CHANGED', 'UNIT_CHANGED', 'LOCKED', 'DISABLED', 'UNIT_DISABLED'))
    )
);

CREATE UNIQUE INDEX legal_review_one_open_per_account_unit
    ON public.legal_review_authorizations(user_id, org_unit_id) WHERE ended_at IS NULL;
CREATE INDEX legal_review_authorizations_org_unit_id_user_id_idx
    ON public.legal_review_authorizations(org_unit_id, user_id);
CREATE INDEX legal_review_authorizations_approver_id_idx ON public.legal_review_authorizations(approver_id);

ALTER TABLE public.penalty_rule_receipts ADD COLUMN review_authorization_id uuid
    REFERENCES public.legal_review_authorizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.penalty_rule_receipts ADD CONSTRAINT legal_review_receipt_command
    CHECK (review_authorization_id IS NULL OR command = 'REVIEW');
CREATE INDEX penalty_rule_receipts_review_authorization_id_idx
    ON public.penalty_rule_receipts(review_authorization_id);

CREATE FUNCTION public.legal_review_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    RAISE EXCEPTION 'LEGAL_REVIEW_HISTORY_IMMUTABLE' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER legal_review_approval_history BEFORE UPDATE OR DELETE OR TRUNCATE ON public.legal_review_approvals
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();
CREATE TRIGGER legal_review_authorization_history BEFORE DELETE OR TRUNCATE ON public.legal_review_authorizations
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();

CREATE FUNCTION public.legal_review_guard_history() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
       OR (to_jsonb(NEW) - ARRAY['ended_at','ended_by','end_reason','end_cause'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['ended_at','ended_by','end_reason','end_cause']) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_HISTORY_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER legal_review_authorization_end_once BEFORE UPDATE ON public.legal_review_authorizations
    FOR EACH ROW EXECUTE FUNCTION public.legal_review_guard_history();

-- These checks serialize against issuance through the same user and unit rows.
-- A READ COMMITTED snapshot after a lock wait must be able to see a new grant.
CREATE FUNCTION public.legal_review_require_read_committed() RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REQUIRES_READ_COMMITTED' USING ERRCODE = '25000';
    END IF;
END;
$$;

CREATE FUNCTION public.legal_review_guard_binding() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    has_open boolean;
BEGIN
    PERFORM public.legal_review_require_read_committed();
    CASE TG_TABLE_NAME
    WHEN 'users' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.user_id = OLD.id) INTO has_open;
    WHEN 'org_units' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.org_unit_id = OLD.id) INTO has_open;
    WHEN 'user_roles' THEN
        -- Direct DML already holds the role row. Fail rather than wait in the
        -- opposite order to a Case operation or to the maintenance writer.
        PERFORM 1 FROM public.users WHERE id = OLD.user_id FOR NO KEY UPDATE NOWAIT;
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.approver_id = OLD.id) INTO has_open;
    WHEN 'user_permissions' THEN
        SELECT EXISTS (SELECT 1 FROM public.legal_review_authorizations a
            WHERE a.ended_at IS NULL AND a.grant_id = OLD.id) INTO has_open;
    ELSE
        RAISE EXCEPTION 'LEGAL_REVIEW_UNEXPECTED_TRIGGER';
    END CASE;
    IF has_open THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REVOKE_REQUIRED' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER legal_review_user_binding BEFORE UPDATE OF org_unit_id, active, locked_at, password_hash ON public.users
    FOR EACH ROW WHEN (OLD.org_unit_id IS DISTINCT FROM NEW.org_unit_id OR (OLD.active AND NOT NEW.active)
        OR (OLD.locked_at IS NULL AND NEW.locked_at IS NOT NULL) OR OLD.password_hash IS DISTINCT FROM NEW.password_hash)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_unit_binding BEFORE UPDATE OF active ON public.org_units
    FOR EACH ROW WHEN (OLD.active AND NOT NEW.active) EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_approver_change BEFORE UPDATE ON public.user_roles
    FOR EACH ROW WHEN (OLD.role_code = 'APPROVER' AND OLD IS DISTINCT FROM NEW)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_approver_delete BEFORE DELETE ON public.user_roles
    FOR EACH ROW WHEN (OLD.role_code = 'APPROVER') EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_grant_change BEFORE UPDATE ON public.user_permissions
    FOR EACH ROW WHEN (OLD.permission_code = 'LEGAL_REVIEW' AND OLD IS DISTINCT FROM NEW)
    EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_grant_delete BEFORE DELETE ON public.user_permissions
    FOR EACH ROW WHEN (OLD.permission_code = 'LEGAL_REVIEW') EXECUTE FUNCTION public.legal_review_guard_binding();
CREATE TRIGGER legal_review_roles_no_truncate BEFORE TRUNCATE ON public.user_roles
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();
CREATE TRIGGER legal_review_grants_no_truncate BEFORE TRUNCATE ON public.user_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION public.legal_review_immutable();

CREATE FUNCTION public.legal_review_qa_target() RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog AS $$
    SELECT coalesce(host(inet_server_addr()) = '127.0.0.1' AND inet_server_port() = 55441
        AND current_database() = 'quanlyphatnguoi_legal_lifecycle_qa', false)
$$;

CREATE FUNCTION public.legal_review_operator(p_deployment uuid)
RETURNS public.legal_review_operators LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    PERFORM public.legal_review_require_read_committed();
    IF NOT public.legal_review_qa_target() OR NOT EXISTS (
        SELECT 1 FROM public.legal_review_deployment WHERE singleton AND deployment_id = p_deployment
    ) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_WRONG_TARGET' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO operator_row FROM public.legal_review_operators WHERE login_role = session_user;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_OPERATOR_REQUIRED' USING ERRCODE = '42501'; END IF;
    RETURN operator_row;
END;
$$;

CREATE FUNCTION public.legal_review_issue(
    p_deployment uuid, p_approval uuid, p_user uuid, p_unit uuid, p_approver uuid, p_reason text,
    p_dry_run boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    account public.users;
    permission_entry public.legal_review_authorizations;
    grant_id uuid;
    issued_at timestamptz(3);
    session_count integer;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF p_user IS NULL OR p_unit IS DISTINCT FROM operator_row.org_unit_id OR operator_row.user_id = p_user THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
    END IF;
    IF p_dry_run IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.legal_review_approvals a WHERE a.id = p_approval AND a.deployment_id = p_deployment
            AND a.user_id = p_user AND a.org_unit_id = p_unit AND a.approver_id = p_approver
            AND a.operator_ref = operator_row.operator_ref AND a.reason = p_reason
    ) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_APPROVAL_MISMATCH' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO account FROM public.users WHERE id = p_user FOR NO KEY UPDATE;
    SELECT * INTO permission_entry FROM public.legal_review_authorizations WHERE approval_id = p_approval;
    IF FOUND THEN
        RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', true);
    END IF;
    PERFORM 1 FROM public.org_units WHERE id = p_unit AND active AND source_type = 'SIMULATED' FOR SHARE;
    IF NOT FOUND OR account.id IS NULL OR account.org_unit_id <> p_unit OR NOT account.active
       OR account.locked_at IS NOT NULL OR account.source_type <> 'SIMULATED'
       OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE id = p_approver AND user_id = p_user
          AND org_unit_id = p_unit AND role_code = 'APPROVER') THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_INELIGIBLE' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM public.legal_review_authorizations
        WHERE user_id = p_user AND org_unit_id = p_unit AND ended_at IS NULL)
       OR EXISTS (SELECT 1 FROM public.user_permissions
        WHERE user_id = p_user AND org_unit_id = p_unit AND permission_code = 'LEGAL_REVIEW') THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_EXISTS' USING ERRCODE = '23505';
    END IF;
    IF p_dry_run THEN RETURN jsonb_build_object('eligible', true); END IF;

    issued_at := clock_timestamp();
    INSERT INTO public.user_permissions(user_id, org_unit_id, permission_code)
        VALUES (p_user, p_unit, 'LEGAL_REVIEW') RETURNING id INTO grant_id;
    INSERT INTO public.legal_review_authorizations(
        approval_id, deployment_id, user_id, org_unit_id, approver_id, grant_id, operator_ref, reason, granted_at
    ) VALUES (p_approval, p_deployment, p_user, p_unit, p_approver, grant_id, operator_row.operator_ref, p_reason, issued_at)
        RETURNING * INTO permission_entry;
    UPDATE public.sessions SET revoked_at = greatest(created_at, issued_at) WHERE user_id = p_user AND revoked_at IS NULL;
    GET DIAGNOSTICS session_count = ROW_COUNT;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, after_json)
        VALUES (p_unit, 'LEGAL_REVIEW_GRANTED', 'LegalReviewAuthorization', permission_entry.id, p_reason, p_approval::text,
            to_jsonb(permission_entry) || jsonb_build_object('sessions_revoked', session_count));
    RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', false);
END;
$$;

-- Internal writer. Its callers hold the account and unit locks, or the
-- exclusive unit lock for bulk revocation. No executable grant to a login.
CREATE FUNCTION public.legal_review_end(p_id uuid, p_grant uuid, p_operator text, p_cause text, p_reason text, p_request uuid)
RETURNS public.legal_review_authorizations LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission_entry public.legal_review_authorizations;
BEGIN
    UPDATE public.legal_review_authorizations
        SET ended_at = greatest(granted_at, clock_timestamp()), ended_by = p_operator, end_reason = p_reason, end_cause = p_cause
        WHERE id = p_id AND grant_id = p_grant AND ended_at IS NULL RETURNING * INTO permission_entry;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
    DELETE FROM public.user_permissions WHERE id = p_grant AND user_id = permission_entry.user_id
        AND org_unit_id = permission_entry.org_unit_id AND permission_code = 'LEGAL_REVIEW';
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, before_json, after_json)
        VALUES (permission_entry.org_unit_id, 'LEGAL_REVIEW_REVOKED', 'LegalReviewAuthorization', permission_entry.id, p_reason,
            p_request::text, jsonb_build_object('grant_id', p_grant, 'open', true), to_jsonb(permission_entry));
    RETURN permission_entry;
END;
$$;

CREATE FUNCTION public.legal_review_revoke(p_deployment uuid, p_id uuid, p_grant uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    permission_entry public.legal_review_authorizations;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF coalesce(length(btrim(p_reason)), 0) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_REASON_REQUIRED' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO permission_entry FROM public.legal_review_authorizations WHERE id = p_id AND grant_id = p_grant
        AND org_unit_id = operator_row.org_unit_id AND deployment_id = p_deployment;
    IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_GRANT_UNAVAILABLE' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.users WHERE id = permission_entry.user_id FOR NO KEY UPDATE;
    PERFORM 1 FROM public.org_units WHERE id = permission_entry.org_unit_id FOR SHARE;
    SELECT * INTO STRICT permission_entry FROM public.legal_review_authorizations WHERE id = p_id;
    IF permission_entry.ended_at IS NOT NULL THEN
        RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', true);
    END IF;
    permission_entry := public.legal_review_end(p_id, p_grant, operator_row.operator_ref, 'REVOKED', p_reason, gen_random_uuid());
    RETURN to_jsonb(permission_entry) || jsonb_build_object('replayed', false);
END;
$$;

CREATE FUNCTION public.legal_review_history(p_deployment uuid, p_user uuid)
RETURNS SETOF public.legal_review_authorizations LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    RETURN QUERY SELECT * FROM public.legal_review_authorizations a WHERE a.user_id = p_user
        AND a.org_unit_id = operator_row.org_unit_id AND a.deployment_id = p_deployment
        ORDER BY a.granted_at DESC, a.id DESC;
END;
$$;

CREATE FUNCTION public.legal_review_preflight(p_deployment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    RETURN jsonb_build_object('deployment_id', p_deployment, 'operator_ref', operator_row.operator_ref,
        'org_unit_id', operator_row.org_unit_id);
END;
$$;

-- The QA maintenance login alone receives EXECUTE on this writer. No admin API
-- calls it. Unlock/reactivation and provisioning a new role cannot issue a grant.
CREATE FUNCTION public.legal_review_change_conditions(
    p_deployment uuid, p_action text, p_subject uuid, p_other uuid, p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    operator_row public.legal_review_operators;
    account public.users;
    permission_entry public.legal_review_authorizations;
    change_id uuid := gen_random_uuid();
    changed_at timestamptz(3) := clock_timestamp();
    scope uuid;
    session_count integer := 0;
BEGIN
    operator_row := public.legal_review_operator(p_deployment);
    IF p_subject IS NULL OR coalesce(length(btrim(p_reason)), 0) NOT BETWEEN 1 AND 500 OR p_action IS NULL
       OR p_action NOT IN ('APPROVER_CHANGED', 'UNIT_CHANGED', 'LOCKED', 'DISABLED', 'UNIT_DISABLED')
       OR ((p_action IN ('APPROVER_CHANGED', 'UNIT_CHANGED')) <> (p_other IS NOT NULL)) THEN
        RAISE EXCEPTION 'LEGAL_REVIEW_INVALID_MAINTENANCE' USING ERRCODE = '22023';
    END IF;
    IF p_action = 'UNIT_DISABLED' THEN
        scope := p_subject;
        PERFORM 1 FROM public.org_units WHERE id = scope AND active FOR NO KEY UPDATE;
        IF NOT FOUND OR scope <> operator_row.org_unit_id THEN
            RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
        END IF;
        FOR permission_entry IN SELECT * FROM public.legal_review_authorizations
            WHERE org_unit_id = scope AND ended_at IS NULL ORDER BY id
        LOOP
            PERFORM public.legal_review_end(permission_entry.id, permission_entry.grant_id, operator_row.operator_ref,
                p_action, p_reason, change_id);
        END LOOP;
        UPDATE public.org_units SET active = false, version = version + 1, updated_at = changed_at WHERE id = scope;
    ELSE
        SELECT * INTO account FROM public.users WHERE id = p_subject FOR NO KEY UPDATE;
        IF NOT FOUND OR account.org_unit_id <> operator_row.org_unit_id THEN
            RAISE EXCEPTION 'LEGAL_REVIEW_FORBIDDEN_TARGET' USING ERRCODE = '42501';
        END IF;
        scope := account.org_unit_id;
        PERFORM 1 FROM public.org_units
            WHERE id = scope OR (p_action = 'UNIT_CHANGED' AND id = p_other) ORDER BY id FOR SHARE;
        FOR permission_entry IN SELECT * FROM public.legal_review_authorizations WHERE user_id = p_subject AND ended_at IS NULL
            AND (p_action <> 'APPROVER_CHANGED' OR approver_id = p_other) ORDER BY id
        LOOP
            PERFORM public.legal_review_end(permission_entry.id, permission_entry.grant_id, operator_row.operator_ref,
                p_action, p_reason, change_id);
        END LOOP;
        IF p_action = 'APPROVER_CHANGED' THEN
            DELETE FROM public.user_roles WHERE id = p_other AND user_id = p_subject AND org_unit_id = scope
                AND role_code = 'APPROVER';
            IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_REVIEW_APPROVER_UNAVAILABLE' USING ERRCODE = '55000'; END IF;
        ELSE
            IF p_action = 'UNIT_CHANGED' AND (p_other = scope OR NOT EXISTS (
                SELECT 1 FROM public.org_units WHERE id = p_other AND active AND source_type = 'SIMULATED'
            )) THEN
                RAISE EXCEPTION 'LEGAL_REVIEW_INVALID_UNIT' USING ERRCODE = '55000';
            END IF;
            UPDATE public.users SET org_unit_id = CASE WHEN p_action = 'UNIT_CHANGED' THEN p_other ELSE org_unit_id END,
                active = active AND p_action NOT IN ('LOCKED', 'DISABLED'),
                locked_at = CASE WHEN p_action = 'LOCKED' THEN coalesce(locked_at, changed_at) ELSE locked_at END,
                version = version + 1, updated_at = changed_at WHERE id = p_subject;
            UPDATE public.sessions SET revoked_at = greatest(created_at, changed_at)
                WHERE user_id = p_subject AND revoked_at IS NULL;
            GET DIAGNOSTICS session_count = ROW_COUNT;
        END IF;
    END IF;
    INSERT INTO public.audit_logs(org_unit_id, action, entity_type, entity_id, reason, request_id, after_json)
        VALUES (scope, 'LEGAL_REVIEW_CONDITION_CHANGED', CASE WHEN p_action = 'UNIT_DISABLED' THEN 'OrgUnit' ELSE 'User' END,
            p_subject, p_reason, change_id::text, jsonb_build_object('operator_ref', operator_row.operator_ref,
                'cause', p_action, 'related_id', p_other, 'sessions_revoked', session_count));
END;
$$;

REVOKE ALL ON FUNCTION public.legal_review_immutable(), public.legal_review_guard_history(),
    public.legal_review_require_read_committed(), public.legal_review_guard_binding(),
    public.legal_review_qa_target(), public.legal_review_operator(uuid), public.legal_review_preflight(uuid),
    public.legal_review_issue(uuid, uuid, uuid, uuid, uuid, text, boolean),
    public.legal_review_end(uuid, uuid, text, text, text, uuid), public.legal_review_revoke(uuid, uuid, uuid, text),
    public.legal_review_history(uuid, uuid), public.legal_review_change_conditions(uuid, text, uuid, uuid, text)
    FROM PUBLIC;

COMMIT;
