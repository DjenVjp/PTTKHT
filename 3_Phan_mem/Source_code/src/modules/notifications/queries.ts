import type { Prisma } from "../../../.local/prisma-client/client";
import type { AuthDb } from "../auth/repository";
import { assigned, authorityAllows, requireCase, staleCase } from "../cases/policy";
import { roleInUnit, type IntakeActor } from "../intake/repository";
import { issuedOutput, recipientOutput, recipientSnapshot, recipients } from "./contract";
import {
  acceptsNoticeCommand, noActiveSlot, noticeCaseBlock, noticeProcessorBlock, noticeReaders, noticeReviewerBlock,
  noticeReviewerMissing, reviewerAuthority, type NoticeCommand,
} from "./service";

const person = { select: { displayNameMock: true } } as const;
const noticeFields = {
  id: true, noticeNumber: true, status: true, version: true, content: true, recipientSnapshot: true, issuedAt: true,
  issuedSnapshot: true, approvedBy: person,
  attempts: {
    orderBy: [{ attemptedAt: "desc" }, { id: "desc" }],
    select: { id: true, channel: true, status: true, attemptedAt: true, resultAt: true, failureReason: true,
      referenceMock: true, recordedBy: person },
  },
} satisfies Prisma.NoticeSelect;

export async function listNotices(db: AuthDb, actor: IntakeActor, caseId: string) {
  const row = await requireCase(db, actor, caseId, noticeReaders, { allowUnitRead: true });
  const canProcess = assigned(row, "PROCESSOR") === actor.user.id && roleInUnit(actor, row.orgUnitId, ["PROCESSOR"]);
  const isReviewer = assigned(row, "APPROVER") === actor.user.id && roleInUnit(actor, row.orgUnitId, ["APPROVER"]);
  const [notices, authority] = await Promise.all([
    db.notice.findMany({ where: { case: { id: caseId } }, select: noticeFields,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    canProcess || isReviewer ? reviewerAuthority(db, row) : null,
  ]);
  const caseBlock = row.status === "NOTIFICATION_PENDING" ? null : noticeCaseBlock;
  const submissionBlock = authorityAllows(authority, "APPROVE_NOTICE") && authorityAllows(authority, "RETURN_NOTICE")
    ? null : noticeReviewerMissing;
  const processBlock = canProcess ? null : noticeProcessorBlock;
  const data = await Promise.all(notices.map(async (notice) => {
    const history = await db.auditLog.findMany({ where: { entityType: "Notice", entityId: notice.id,
      newVersion: { lte: notice.version } }, orderBy: [{ newVersion: "desc" }, { id: "desc" }],
      select: { id: true, action: true, occurredAt: true, reason: true, requestId: true, newVersion: true, actor: person } });
    function blocked(command: NoticeCommand, permission: string | null) {
      return caseBlock ?? permission ?? (acceptsNoticeCommand(command, notice.status) ? null : "Thông báo chưa ở trạng thái phù hợp.");
    }
    return {
      ...notice, history, recipientSnapshot: recipientOutput.parse(notice.recipientSnapshot),
      issuedSnapshot: notice.issuedSnapshot ? issuedOutput.parse(notice.issuedSnapshot) : null,
      commands: {
        edit: blocked("EDIT_NOTICE", processBlock),
        submit: blocked("SUBMIT_NOTICE", processBlock) ?? submissionBlock,
        approve: blocked("APPROVE_NOTICE", isReviewer && authorityAllows(authority, "APPROVE_NOTICE") ? null : noticeReviewerBlock),
        return: blocked("RETURN_NOTICE", isReviewer && authorityAllows(authority, "RETURN_NOTICE") ? null : noticeReviewerBlock),
        issue: blocked("ISSUE_NOTICE", processBlock),
        dispatch: blocked("RECORD_DISPATCH", processBlock),
      },
    };
  }));
  const current = await requireCase(db, actor, caseId, noticeReaders, { allowUnitRead: true });
  if (current.version !== row.version) throw staleCase();
  return { data, meta: {
    caseVersion: row.version, createBlock: caseBlock ?? processBlock ??
      (notices.some((notice) => notice.status !== "VOIDED") ? noActiveSlot : null),
    recipients: (Object.keys(recipients) as (keyof typeof recipients)[]).map(recipientSnapshot),
  } };
}
