import { z } from "zod";
import { DeliveryChannel } from "../../../.local/prisma-client/enums";
import { ADMIN_REFERENCE_REGEX } from "../../shared/admin-codes";
import { versionInput } from "../intake/contract";

export const recipients = {
  "DEMO-POST": { label: "Đầu mối tiếp nhận bưu gửi mô phỏng", destination: "Điểm nhận mẫu A" },
  "DEMO-DESK": { label: "Đầu mối tiếp nhận trực tiếp mô phỏng", destination: "Điểm nhận mẫu B" },
} as const;

type RecipientCode = keyof typeof recipients;
const recipientCode = z.enum(["DEMO-POST", "DEMO-DESK"]);
export const recipientSnapshot = (code: RecipientCode) => ({
  code, ...recipients[code], source: "Danh mục đầu mối giả lập UC-06",
});

export const noticeDraftInput = versionInput.extend({
  recipientCode,
  content: z.string().trim().min(1).max(2000),
});
export const recipientOutput = z.object({ code: recipientCode, label: z.string(), destination: z.string(), source: z.string() });
export const issuedOutput = z.object({ caseNumber: z.string(), verificationRevision: z.number(), noticeNumber: z.string(),
  unitName: z.string(), recipient: recipientOutput, content: z.string(), issuedAt: z.string() });
const reason = z.string().trim().min(1).max(500);
export const noticeActionInput = versionInput.extend({ reason: reason.optional() });
export const returnNoticeInput = versionInput.extend({ reason });
const dispatchFields = versionInput.extend({
  channel: z.enum(DeliveryChannel),
  referenceMock: z.string().trim().regex(ADMIN_REFERENCE_REGEX).optional(),
});
export const dispatchInput = z.discriminatedUnion("outcome", [
  dispatchFields.extend({ outcome: z.literal("SUCCESS") }),
  dispatchFields.extend({ outcome: z.literal("FAILED"), failureReason: reason.optional() }),
]);

export type NoticeDraftInput = z.infer<typeof noticeDraftInput>;
export type NoticeActionInput = z.infer<typeof noticeActionInput>;
export type DispatchInput = z.infer<typeof dispatchInput>;
