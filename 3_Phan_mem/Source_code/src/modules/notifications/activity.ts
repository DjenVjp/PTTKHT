import type { AuthDb } from "../auth/repository";

export function activeNotice(db: AuthDb, caseId: string) {
  return db.notice.findFirst({ where: { caseId, status: { not: "VOIDED" } }, select: { id: true } });
}

export const activeNoticeTransferBlock = "Hồ sơ có thông báo đang xử lý. Chưa thể chuyển hồ sơ.";

export async function successfulDelivery(db: AuthDb, caseId: string) {
  const attempt = await db.deliveryAttempt.findFirst({
    where: { status: "SUCCESS", resultAt: { lte: new Date() },
      notice: { caseId, status: "ISSUED", issuedAt: { not: null } } },
    select: { id: true, attemptedAt: true, notice: { select: { issuedAt: true } } },
  });
  return attempt && attempt.notice.issuedAt && attempt.attemptedAt >= attempt.notice.issuedAt ? attempt.id : null;
}
