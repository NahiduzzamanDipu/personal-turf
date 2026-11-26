import { handler, ok } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { enqueueJob } from "@/jobs/queue";
import { audit } from "@/lib/audit";

/** Re-queues a failed/skipped notification. The idempotency key stays, so it can never double-send once SENT. */
export const POST = handler(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requirePermission("sms.manage", "notifications.send");
  const { id } = await params;
  const log = await db.notificationLog.findUnique({ where: { id } });
  if (!log) throw notFound("Notification");
  if (log.status === "SENT") throw badRequest("Already sent");
  if (log.attempts >= 8) throw badRequest("Retry limit reached for this message");
  await db.notificationLog.update({ where: { id }, data: { status: "QUEUED", error: null } });
  await enqueueJob("notification.send", { logId: id }, { uniqueKey: `notif:${id}:retry:${log.attempts}`, maxAttempts: 2 });
  await audit(user.id, "notification.retry", "NotificationLog", id);
  return ok({ queued: true });
});
