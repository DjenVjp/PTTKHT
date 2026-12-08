import { z } from "zod";
import { getProjectDatabase } from "../../shared/db/client";
import { readProjectDatabaseUrl } from "../../shared/db/database-url";
import { finalDemoTarget, getProjectProfile, projectTargets } from "../../shared/project-profile";
import { matchesQaConnection } from "../../shared/db/qa-target";
import type { AuthDb } from "../auth/repository";
import { createAuthService } from "../auth/service";
import { normalizePlate } from "../intake/contract";
import { editionPolicyVersion, editionSchemaVersion, editionSnapshot } from "./edition-contract";

export const demoLookupPath = "/demo/tra-cuu";
const b4Target = { ...projectTargets["b4-qa"], host: "127.0.0.1", authority: "127.0.0.1:4349", cluster: "qlpn-b4-qa" };
const lookupTargets = { "b4-qa": b4Target, "final-demo": finalDemoTarget } as const;
const maxResults = 20;

export const demoLookupInput = z.strictObject({
  plate: z.string().max(24).regex(/^[a-z0-9 .-]+$/i).transform(normalizePlate).pipe(z.string().regex(/^DEMO[0-9]{6}$/))
    .transform((value) => "DEMO-" + value.slice(4)),
  vehicleType: editionSnapshot.shape.vehicleType,
});

export function demoLookupConfigured(host: string | null) {
  const profile = getProjectProfile();
  if (profile !== "b4-qa" && profile !== "final-demo") return false;
  const { authority } = lookupTargets[profile];
  return host === authority && process.env.AUTH_ORIGIN === "http://" + authority;
}

export function demoLookupTargetMatches(db: AuthDb) {
  return matchesQaConnection(db, getProjectProfile() === "final-demo" ? finalDemoTarget : b4Target);
}

async function lookupSnapshots(db: AuthDb, orgUnitId: string, { plate, vehicleType }: z.output<typeof demoLookupInput>) {
  const rows = await db.$queryRaw<{ payload: unknown }[]>`
    SELECT r.payload
    FROM public.publication_editions e
    JOIN public.publication_edition_approvals a
      ON a.edition_id = e.id AND a.content_version = e.submitted_content_version
    JOIN public.publication_edition_revisions r
      ON r.edition_id = a.edition_id AND r.content_version = a.content_version
      AND r.policy_version = a.policy_version AND r.preview_digest = a.preview_digest
    JOIN public.publication_demo_rounds d ON d.id = e.demo_round_id
    JOIN public.publication_fixture_bindings b ON b.event_id = r.fixture_event_id AND b.demo_round_id = d.id
    WHERE a.org_unit_id = ${orgUnitId}::uuid AND e.status = 'PUBLISHED'
      AND e.published_at <= statement_timestamp() AND statement_timestamp() < e.expires_at
      AND d.started_at <= statement_timestamp() AND statement_timestamp() < d.ends_at
      AND r.schema_version = ${editionSchemaVersion} AND r.policy_version = ${editionPolicyVersion}
      AND r.payload->>'demoPlate' = ${plate} AND r.payload->>'vehicleType' = ${vehicleType}
    ORDER BY e.published_at DESC, e.id
    LIMIT ${maxResults}
  `;
  return rows.flatMap(({ payload }) => {
    const snapshot = editionSnapshot.safeParse(payload);
    return snapshot.success ? [snapshot.data] : [];
  });
}

export async function withDemoLookupSession<T>(host: string | null, token: string | undefined,
  read: (lookup: (input: z.output<typeof demoLookupInput>) => ReturnType<typeof lookupSnapshots>, userId: string) => Promise<T>) {
  if (!demoLookupConfigured(host)) return { kind: "unavailable" } as const;
  try {
    readProjectDatabaseUrl();
  } catch {
    return { kind: "unavailable" } as const;
  }
  return getProjectDatabase().$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    if (!await demoLookupTargetMatches(tx)) return { kind: "unavailable" } as const;
    const auth = createAuthService(tx, (work) => work(tx));
    const actor = await auth.authenticate(token);
    if (!actor) return { kind: "unauthenticated" } as const;
    const data = await read((input) => lookupSnapshots(tx, actor.user.orgUnit.id, input), actor.user.id);
    return { kind: "ok", data } as const;
  }, { isolationLevel: "RepeatableRead" });
}
