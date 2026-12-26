BEGIN;

DO $$
BEGIN
    IF current_database() <> 'quanlyphatnguoi_8d2_demo' OR current_user <> 'qlpn_8d2_app'
        OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
        OR inet_server_port() IS DISTINCT FROM 55432 THEN
        RAISE EXCEPTION 'Publication policy migration requires the verified 8d2-demo database';
    END IF;
END;
$$;

ALTER TABLE publication_edition_revisions
    DROP CONSTRAINT publication_edition_revision_shape,
    ADD CONSTRAINT publication_edition_revision_shape CHECK (
        content_version > 0 AND source_revision > 0 AND schema_version = 1
        AND policy_version IN ('8D-2A-PROPOSED-1', '8D-2-DEMO-1')
        AND source_fingerprint ~ '^[0-9a-f]{64}$' AND preview_digest ~ '^[0-9a-f]{64}$'
        AND jsonb_typeof(payload) = 'object'
        AND payload ?& ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus']
        AND payload - ARRAY['vehicleType', 'demoPlate', 'violationDate', 'demoArea', 'behaviorGroup', 'demoStatus'] = '{}'::jsonb
        AND (payload->>'vehicleType' IN ('CAR', 'MOTORCYCLE', 'OTHER')) IS TRUE
        AND (payload->>'demoPlate' ~ '^DEMO-[0-9]{6}$') IS TRUE
        AND (payload->>'violationDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            AND pg_input_is_valid(payload->>'violationDate', 'date')) IS TRUE
        AND (payload->>'demoArea' IN ('DEMO_AREA_A', 'DEMO_AREA_B')) IS TRUE
        AND (payload->>'behaviorGroup' IN ('SIGNAL', 'LANE', 'SPEED')) IS TRUE
        AND (payload->>'demoStatus' = 'NOTICE_RECORDED') IS TRUE
    );

COMMIT;
