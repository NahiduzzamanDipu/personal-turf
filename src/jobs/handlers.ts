import { db } from "@/lib/db";
import { deliverNotification, notify } from "@/server/notifications";
import { processFootageRequest, purgeExpiredFootage } from "@/server/footage";
import { purgeExpiredHolds } from "@/server/bookings/engine";
import { ACTIVE_STATUSES, type BookingStatus } from "@/server/bookings/status";
import type { JobHandler } from "./queue";

export const jobHandlers: Record<string, JobHandler> = {
  "notification.send": deliverNotification,
  "footage.process": processFootageRequest,
  async "booking.reminder"({ bookingId, startsAt }: { bookingId: string; startsAt: string }) {
    const b = await db.booking.findUnique({ where: { id: bookingId } });
    // Skip if cancelled or rescheduled since the reminder was queued.
    if (!b || !ACTIVE_STATUSES.includes(b.status as BookingStatus) || b.startsAt.toISOString() !== startsAt) return;
    await notify(b.type === "GAMING" ? "gaming.reminder" : "booking.reminder", { bookingId });
    if (b.amountPaid < b.depositRequired) await notify("payment.reminder", { bookingId });
  },
  async "webhook.deliver"({ webhookId, event, data }: { webhookId: string; event: string; data: unknown }) {
    const { deliverWebhook } = await import("@/server/webhooks");
    await deliverWebhook(webhookId, event, data);
  },
};

/** Periodic housekeeping, run by the worker every minute. */
export async function housekeeping() {
  const holds = await purgeExpiredHolds();
  const hour = new Date().getUTCMinutes() === 0;
  const footage = hour ? await purgeExpiredFootage() : 0;
  // Auto-mark finished sessions as completed one hour after end if checked in.
  const done = await db.booking.findMany({ where: { status: { in: ["CHECKED_IN", "IN_PROGRESS"] }, endsAt: { lt: new Date(Date.now() - 3600_000) } }, select: { id: true } });
  if (done.length) {
    const { changeStatus } = await import("@/server/bookings/engine");
    for (const d of done) await changeStatus(d.id, "COMPLETED", null, "Auto-completed").catch(() => {});
  }
  return { holds, footage, completed: done.length };
}
