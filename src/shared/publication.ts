import type { ObservedVehicleType, PublicationStatus } from "../../.local/prisma-client/enums";

export type PublicationPreview = {
  revision: number;
  schemaVersion: number;
  sourceRevision: number;
  vehicleType: ObservedVehicleType | null;
  recordedAt: string;
};

export type PublicationView = {
  data: {
    id: string;
    status: PublicationStatus;
    rowVersion: number;
    submittedAt: string | null;
    latest: PublicationPreview;
    history: PublicationPreview[];
  } | null;
  page: { number: number; hasMore: boolean };
  meta: { caseVersion: number; writeBlock: string | null; closed: boolean; gateMessage: string };
};
