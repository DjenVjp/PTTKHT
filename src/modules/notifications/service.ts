import { createHash } from "node:crypto";
import { lockWriteIdentity } from "../auth/write-identity";
import type { Notice, Prisma } from "../../../.local/prisma-client/client";
import type { NoticeReceiptCommand, NoticeStatus } from "../../../.local/prisma-client/enums";
import type { AuthDb, RunAuthTransaction } from "../auth/repository";
import {
  assigned, business, caseAuthority, lockCase, requireAuthority, requireCase, staleCase, type StoredCase,
} from "../cases/policy";
import { recordNoticeDelivered } from "../cases/service";
import { IntakeError } from "../intake/errors";
import { missing, refused, type IntakeActor } from "../intake/repository";
import { activeNotice } from "./activity";
import { recipientSnapshot, type DispatchInput, type NoticeActionInput, type NoticeDraftInput } from "./contract";

export const noticeReaders: ("VERIFIER" | "PROCESSOR" | "APPROVER")[] = ["VERIFIER", "PROCESSOR", "APPROVER"];
export const noticeCaseBlock = "Hồ sơ cần ở trạng thái Chờ thông báo.";
export const noticeProcessorBlock = "Cần là người được giao xử lý hồ sơ.";
export const noticeReviewerBlock = "Cần là người được giao duyệt và có quyền mô phỏng cho thao tác này.";
export const noticeReviewerMissing = "Cần giao người duyệt có quyền mô phỏng duyệt và trả thông báo.";
export const noActiveSlot = "Hồ sơ đã có thông báo đang xử lý.";
const staleNotice = () => new IntakeError("CONFLICT_VERSION", "Thông báo đã thay đổi. Vui lòng tải lại.");
const invalidState = (message = "Thao tác không phù hợp với trạng thái thông báo hiện tại.") =>
  new IntakeError("INVALID_TRANSITION", message);

const transitions = {
  EDIT_NOTICE: { from: ["DRAFT", "RETURNED"], to: "DRAFT" },
  SUBMIT_NOTICE: { from: ["DRAFT"], to: "PENDING_APPROVAL" },
  APPROVE_NOTICE: { from: ["PENDING_APPROVAL"], to: "APPROVED" },
  RETURN_NOTICE: { from: ["PENDING_APPROVAL"], to: "RETURNED" },
  ISSUE_NOTICE: { from: ["APPROVED"], to: "ISSUED" },
  RECORD_DISPATCH: { from: ["ISSUED"], to: "ISSUED" },
} satisfies Record<string, { from: NoticeStatus[]; to: NoticeStatus }>;
export type NoticeCommand = keyof typeof transitions;
type ReviewCommand = "APPROVE_NOTICE" | "RETURN_NOTICE";
type Input = NoticeDraftInput | NoticeActionInput | DispatchInput;
type CommandCall =
  | [action: "EDIT_NOTICE", input: NoticeDraftInput, requestId: string]
  | [action: "SUBMIT_NOTICE" | "RETURN_NOTICE", input: NoticeActionInput, requestId: string]
  | [action: "APPROVE_NOTICE" | "ISSUE_NOTICE", input: NoticeActionInput, requestId: string, key: string]
  | [action: "RECORD_DISPATCH", input: DispatchInput, requestId: string, key: string];
const roleFor = (command: NoticeCommand) => command === "APPROVE_NOTICE" || command === "RETURN_NOTICE" ? "APPROVER" : "PROCESSOR";
const isReview = (command: NoticeCommand): command is ReviewCommand => roleFor(command) === "APPROVER";

export function acceptsNoticeCommand(command: NoticeCommand, status: NoticeStatus) {
  const from: NoticeStatus[] = transitions[command].from;
  return from.includes(status);
}

export async function reviewerAuthority(db: AuthDb, row: StoredCase) {
  const reviewer = assigned(row, "APPROVER");
  return reviewer ? caseAuthority(db, reviewer, row.orgUnitId) : null;
}

async function requireLockedCase(db: AuthDb, actor: IntakeActor, id: string, role: "PROCESSOR" | "APPROVER") {
  await requireCase(db, actor, id, [role]);
  await lockCase(db, id);
  await lockWriteIdentity(db, actor.id, actor.user.id);
  const row = await requireCase(db, actor, id, [role]);
  if (assigned(row, role) !== actor.user.id) throw refused();
  return row;
}

function response(notice: Pick<Notice, "id" | "noticeNumber" | "status" | "version">,
  row: Pick<StoredCase, "status" | "version">, attemptId: string | null = null, replayed = false,
) {
  return { id: notice.id, noticeNumber: notice.noticeNumber, status: notice.status, version: notice.version,
    case: { status: row.status, version: row.version }, attemptId, replayed };
}

async function audit(db: AuthDb, actor: IntakeActor, row: StoredCase, requestId: string,
  command: NoticeCommand | "CREATE_NOTICE", next: Notice, previous?: Notice, reason?: string,
  details: Prisma.InputJsonObject = {},
) {
  const draft = (notice: Notice) => ({ recipient: notice.recipientSnapshot ?? {}, content: notice.content });
  const includeDraft = command === "CREATE_NOTICE" || command === "EDIT_NOTICE" || command === "SUBMIT_NOTICE";
  await db.auditLog.create({ data: {
    actorUserId: actor.user.id, effectiveRoleCode: command === "CREATE_NOTICE" ? "PROCESSOR" : roleFor(command),
    orgUnitId: row.orgUnitId, entityType: "Notice", entityId: next.id, action: command, requestId, reason,
    oldVersion: previous?.version, newVersion: next.version,
    ...(previous && { beforeJson: { status: previous.status, ...(includeDraft && draft(previous)) } }),
    afterJson: {
      caseId: row.id, status: next.status, ...(includeDraft && draft(next)),
      ...(next.issuedAt && { issuedAt: next.issuedAt.toISOString() }), ...details,
    },
  } });
}

function receiptFor(actor: IntakeActor, command: NoticeReceiptCommand, key: string, id: string, input: Input) {
  const identity = { actorId: actor.user.id, command, key };
  const requestHash = createHash("sha256").update(JSON.stringify({ id, input })).digest("hex");
  return {
    async replay(db: AuthDb, notice: Notice) {
      const receipt = await db.noticeCommandReceipt.findUnique({ where: { actorId_command_key: identity } });
      if (!receipt) return null;
      if (receipt.noticeId !== notice.id || receipt.requestHash !== requestHash) {
        throw new IntakeError("IDEMPOTENCY_KEY_REUSED", "Mã gửi lại đã được dùng cho nội dung khác.");
      }
      return response({ ...notice, status: transitions[command].to, version: receipt.noticeVersion },
        { status: receipt.caseStatus, version: receipt.caseVersion }, receipt.attemptId, true);
    },
    save(db: AuthDb, notice: Notice, row: Pick<StoredCase, "status" | "version">, attemptId: string | null) {
      return db.noticeCommandReceipt.create({ data: { ...identity, requestHash, noticeId: notice.id,
        noticeVersion: notice.version, caseVersion: row.version, caseStatus: row.status, attemptId } });
    },
  };
}

export function createNoticeService(atomic: RunAuthTransaction) {
  function create(actor: IntakeActor, id: string, input: NoticeDraftInput, requestId: string) {
    return atomic(async (db) => {
      const row = await requireLockedCase(db, actor, id, "PROCESSOR");
      if (row.version !== input.expectedVersion) throw staleCase();
      if (row.status !== "NOTIFICATION_PENDING") throw invalidState(noticeCaseBlock);
      if (await activeNotice(db, id)) throw invalidState(noActiveSlot);
      const next = await db.notice.create({ data: { caseId: id, content: input.content,
        recipientSnapshot: recipientSnapshot(input.recipientCode) } });
      await audit(db, actor, row, requestId, "CREATE_NOTICE", next);
      return response(next, row);
    });
  }

  async function command(actor: IntakeActor, id: string, ...[action, input, requestId, key]: CommandCall) {
    const usesReceipt = action === "APPROVE_NOTICE" || action === "ISSUE_NOTICE" || action === "RECORD_DISPATCH";
    if (usesReceipt && !key) throw new IntakeError("INVALID_INPUT", "Thiếu mã gửi lại cho thao tác thông báo.");
    const receipt = usesReceipt && key
      ? receiptFor(actor, action, key, id, input) : undefined;

    const execute = (onlyReplay: boolean) => atomic(async (db) => {
      const ref = await db.notice.findUnique({ where: { id }, select: { caseId: true } });
      if (!ref) throw missing();
      const role = roleFor(action);
      const row = await requireLockedCase(db, actor, ref.caseId, role);
      const notice = await db.notice.findUniqueOrThrow({ where: { id } });
      const authority = isReview(action) ? requireAuthority(await reviewerAuthority(db, row), action) : undefined;
      const replay = await receipt?.replay(db, notice);
      if (replay || onlyReplay) return replay;
      if (notice.version !== input.expectedVersion) throw staleNotice();
      if (row.status !== "NOTIFICATION_PENDING") throw invalidState(noticeCaseBlock);
      if (!acceptsNoticeCommand(action, notice.status)) throw invalidState();

      if (action === "SUBMIT_NOTICE") {
        const reviewer = await reviewerAuthority(db, row);
        if (!reviewer?.actions.includes("APPROVE_NOTICE") || !reviewer.actions.includes("RETURN_NOTICE")) {
          throw business(noticeReviewerMissing);
        }
      }
      const data: Prisma.NoticeUncheckedUpdateManyInput = { status: transitions[action].to, version: { increment: 1 } };
      const details: Prisma.InputJsonObject = authority ? { authorityProfileId: authority.id } : {};
      const now = new Date();
      if (action === "EDIT_NOTICE") {
        data.recipientSnapshot = recipientSnapshot(input.recipientCode);
        data.content = input.content;
      }
      if (action === "APPROVE_NOTICE") data.approvedById = actor.user.id;
      if (action === "ISSUE_NOTICE") {
        const { name } = await db.orgUnit.findUniqueOrThrow({ where: { id: row.orgUnitId }, select: { name: true } });
        data.issuedAt = now;
        data.issuedSnapshot = { caseNumber: row.caseNumber, verificationRevision: row.verificationRevision,
          noticeNumber: notice.noticeNumber, unitName: name, recipient: notice.recipientSnapshot,
          content: notice.content, issuedAt: now.toISOString(), issuedById: actor.user.id };
      }
      if (action === "RECORD_DISPATCH") {
        if (input.outcome === "FAILED" && !input.failureReason) throw business("Cần ghi lý do gửi thất bại.");
        if (input.outcome === "SUCCESS" && !input.referenceMock) throw business("Cần mã ghi nhận gửi mô phỏng.");
      }
      const changed = await db.notice.updateMany({ where: { id, version: input.expectedVersion }, data });
      if (!changed.count) throw staleNotice();
      const next = await db.notice.findUniqueOrThrow({ where: { id } });
      const reason = "reason" in input ? input.reason : undefined;

      if (action === "RECORD_DISPATCH") {
        const failureReason = input.outcome === "FAILED" ? input.failureReason : undefined;
        const attempt = await db.deliveryAttempt.create({ data: { noticeId: id, channel: input.channel, status: input.outcome,
          attemptedAt: now, resultAt: now, failureReason, referenceMock: input.referenceMock, recordedById: actor.user.id } });
        const current = input.outcome === "SUCCESS" ? await recordNoticeDelivered(db, actor, row, id, attempt.id, requestId) : row;
        await receipt?.save(db, next, current, attempt.id);
        await audit(db, actor, row, requestId, action, next, notice, failureReason,
          { attemptId: attempt.id, outcome: attempt.status, channel: attempt.channel, caseStatus: current.status });
        return response(next, current, attempt.id);
      }
      await receipt?.save(db, next, row, null);
      await audit(db, actor, row, requestId, action, next, notice, reason, details);
      return response(next, row);
    });

    try {
      return (await execute(false))!;
    } catch (error) {
      if (receipt && error instanceof Error && "code" in error && error.code === "P2002") {
        const replay = await execute(true);
        if (replay) return replay;
      }
      throw error;
    }
  }
  return { create, command };
}
