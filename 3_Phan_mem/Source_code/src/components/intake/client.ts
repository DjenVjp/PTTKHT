"use client";

import { displayCopy } from "../ui-copy";
import { useEffect, useState } from "react";
import type { CameraEventStatus, ObservedVehicleType, VerificationResult } from "../../../.local/prisma-client/enums";
import { VIETNAM_VEHICLE_LABELS } from "../../shared/vietnam-plate";
import { formatVietnamDateTime } from "../../shared/vietnam-time";

export const states = {
  RECEIVED: "Đã tiếp nhận", VERIFYING: "Đang xác minh", NEEDS_CORRECTION: "Cần bổ sung", VERIFIED: "Đã xác minh",
  REJECTED: "Đã loại bỏ", DUPLICATE: "Đã xác nhận trùng", REOPENED_FOR_VERIFICATION: "Mở lại xác minh",
} satisfies Record<CameraEventStatus, string>;
export const vehicles = VIETNAM_VEHICLE_LABELS satisfies Record<ObservedVehicleType, string>;

export type Catalog = {
  sources: { id: string; code: string; label: string; canCreate: boolean }[];
  types: { id: string; code: string; name: string }[];
  canCreate: boolean;
  canVerify: boolean;
};
export type EventSummary = {
  id: string; sourceEventKey: string | null; plateObserved: string; plateNormalized: string;
  vehicleTypeObserved: ObservedVehicleType; occurredAt: string; detectedAt: string;
  locationText: string; status: CameraEventStatus; version: number; intakeRevision: number;
  cameraSource: { id: string; label: string }; orgUnit: { id: string; name: string };
  _count: { evidence: number };
};
export type EventDetail = EventSummary & {
  linkedCase: { id: string; caseNumber: string } | null;
  v2ReadOnly?: boolean;
  readOnlyOwnerName?: string | null;
  missingEvidenceReason: string | null; duplicateOfEventId: string | null;
  evidence: { id: string; mime: string; sizeBytes: number; sha256: string; capturedAt: string; revision: number }[];
  verifications: { id: string; revision: number; result: VerificationResult; reason: string; duplicateResolutionReason: string | null;
    createdAt: string; reviewer: { displayNameMock: string }; violationType: { name: string } | null }[];
  warnings: { id: string; occurredAt: string; locationText: string; plateObserved: string; signal: "METADATA" | "IMAGE" }[];
  allowed: { edit: boolean; upload: boolean; flag: boolean; start: boolean; submit: boolean; reopen: boolean; createCase: boolean };
};

export const area = "/quan-ly/du-lieu-vi-pham";
export const card = "rounded-lg border border-outline bg-surface p-5 sm:p-6";
export const button = "inline-flex min-h-11 touch-manipulation items-center justify-center rounded-md bg-action px-4 py-2 font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-65";
export const field = "block w-full rounded-md border border-outline bg-white px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-action";
export const link = "text-action underline underline-offset-2 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

export const dateLabel = (value: string) => formatVietnamDateTime(value);
export const localDate = (value: string) => new Date(Date.parse(value) + 25_200_000).toISOString().slice(0, 16);
export const timestamp = (value: string) => value ? new Date(value + "+07:00").toISOString() : "";

export class IntakeApiError extends Error {
  constructor(message: string, readonly status: number, options?: ErrorOptions) { super(message, options); }
}

export async function intakeApi<T>(path: string, options?: RequestInit) {
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, { ...options, cache: "no-store" });
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new Error("Không thể kết nối với hệ thống. Vui lòng thử lại.", { cause: error });
  }
  if (response.status === 401) {
    const returnTo = window.location.pathname + window.location.search;
    const caseRoute = path.startsWith("/cases") || path.startsWith("/notices") || path.startsWith("/publications") ||
      path.startsWith("/publication-editions") || path.startsWith("/decisions") || path.startsWith("/compliance-records");
    window.location.replace(caseRoute ? "/login?" + new URLSearchParams({ returnTo }) : "/login");
  }
  const fallback = "Không tải được dữ liệu.";
  const body = await response.json().catch((cause) => {
    throw new IntakeApiError(fallback, response.status, { cause });
  });
  if (!response.ok) {
    const message = body?.error?.message;
    throw new IntakeApiError(typeof message === "string" && message ? message : fallback, response.status);
  }
  return body as T;
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export const errorMessage = (error: unknown) => error instanceof Error ? displayCopy(error.message) : "Không thể thực hiện thao tác.";

export function useIntake<T>(path: string, revision = 0) {
  const key = path + "#" + revision;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    intakeApi<T>(path, { signal: controller.signal })
      .then((data) => setResult({ key, data }))
      .catch((error) => { if (!controller.signal.aborted) setResult({ key, error: errorMessage(error) }); });
    return () => controller.abort();
  }, [key, path]);
  return result?.key === key ? result : undefined;
}
