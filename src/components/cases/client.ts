import type { CaseStatus } from "../../../.local/prisma-client/enums";
import { formatVietnamDateTime } from "../../shared/vietnam-time";
import type { caseDetail, listCases } from "../../modules/cases/queries";
import type { listProceedings, readInternalDraft } from "../../modules/proceedings/queries";
import type { listDecisionDrafts, readDecisionDraft } from "../../modules/proceedings/decision-draft-queries";
import type { readCompliance } from "../../modules/proceedings/compliance-queries";

type Json<T> = T extends Date ? string : T extends object ? { [Key in keyof T]: Json<T[Key]> } : T;
export type CaseList = Json<Awaited<ReturnType<typeof listCases>>>;
export type CaseDetail = Json<Awaited<ReturnType<typeof caseDetail>>>;
export type Person = CaseDetail["commands"]["processors"][number];
export type Proceedings = Json<Awaited<ReturnType<typeof listProceedings>>>;
export type InternalDraft = Json<Awaited<ReturnType<typeof readInternalDraft>>>;
export type DecisionDraftList = Json<Awaited<ReturnType<typeof listDecisionDrafts>>>;
export type DecisionDraftDetail = Json<Awaited<ReturnType<typeof readDecisionDraft>>>;
export type ComplianceDetail = Json<Awaited<ReturnType<typeof readCompliance>>>;

export const casesPath = "/quan-ly/ho-so";
export const caseDateLabel = (value: string) => formatVietnamDateTime(value);
export const caseStates = {
  NEW: "Hồ sơ mới",
  PENDING_APPROVAL: "Chờ duyệt",
  RETURNED_FOR_VERIFICATION: "Cần xác minh lại",
  NOTIFICATION_PENDING: "Chờ thông báo",
  AWAITING_CONTACT: "Chờ liên hệ giải quyết",
  UNDER_RESOLUTION: "Đang giải quyết",
  AWAITING_COMPLIANCE: "Chờ chấp hành",
  CLOSED_COMPLIED: "Hoàn tất chấp hành",
  CLOSED_NO_PENALTY: "Kết thúc không xử phạt",
  TRANSFERRED: "Đã chuyển xử lý",
} satisfies Record<CaseStatus, string>;
