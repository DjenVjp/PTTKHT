export const finalDemoTarget = {
  port: 55450, database: "quanlyphatnguoi_final_demo", role: "qlpn_final_demo_app", uploads: "uploads-final-demo",
  cluster: "qlpn-final-demo", host: "127.0.0.1", authority: "127.0.0.1:4350",
} as const;

export const v2Target = {
  port: 55460, database: "quanlyphatnguoi_v2", role: "qlpn_v2_app", uploads: "uploads-v2",
  cluster: "qlpn-v2", host: "127.0.0.1", authority: "127.0.0.1:4360",
} as const;

export const v24Target = {
  port: 55464, database: "quanlyphatnguoi_v24", role: "qlpn_v24_app", uploads: "uploads-v24",
  cluster: "qlpn-v24", host: "127.0.0.1", authority: "127.0.0.1:4364",
} as const;

export const projectTargets = {
  project: { port: 55432, database: "quanlyphatnguoi_db", role: "qlpn_app", uploads: "uploads" },
  "8d2-demo": { port: 55432, database: "quanlyphatnguoi_8d2_demo", role: "qlpn_8d2_app", uploads: "uploads-8d2" },
  "b4-qa": { port: 55449, database: "quanlyphatnguoi_uc11_b4_qa", role: "qlpn_uc11_b4_qa", uploads: "uploads-b4-qa" },
  "final-demo": finalDemoTarget,
  "v2": v2Target,
} as const;

type ProjectProfile = keyof typeof projectTargets;

export function getV2Target() {
  const dataset = process.env.QLPN_V2_DATASET;
  if (dataset === "realistic") return v24Target;
  if (!dataset) return v2Target;
  throw new Error("QLPN_V2_DATASET must be realistic or unset.");
}

export function getProjectTarget(profile: ProjectProfile) {
  return profile === "v2" ? getV2Target() : projectTargets[profile];
}

const runtime = globalThis as typeof globalThis & { qlpnProfile?: ProjectProfile };

export function getProjectProfile(): ProjectProfile {
  const configured = process.env.QLPN_PROFILE ?? "project";
  if (configured !== "project" && configured !== "8d2-demo" && configured !== "b4-qa" &&
      configured !== "final-demo" && configured !== "v2") {
    throw new Error("QLPN_PROFILE must be project, 8d2-demo, b4-qa, final-demo or v2.");
  }
  if (runtime.qlpnProfile && runtime.qlpnProfile !== configured) {
    throw new Error("Restart the process to change QLPN_PROFILE.");
  }
  runtime.qlpnProfile = configured;
  return configured;
}
