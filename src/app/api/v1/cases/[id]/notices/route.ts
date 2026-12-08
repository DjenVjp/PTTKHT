import { noticeHandlers } from "@/modules/notifications/http";

export const runtime = "nodejs";
export const GET = noticeHandlers.list;
export const POST = noticeHandlers.create;
