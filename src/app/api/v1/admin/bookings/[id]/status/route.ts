import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { can, requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { forbidden, notFound } from "@/lib/errors";
import { changeStatus } from "@/server/bookings/engine";
import { BOOKING_STATUSES } from "@/server/bookings/status";
import { emitWebhook } from "@/server/webhooks";
import type { PermissionKey } from "@/lib/permissions";

/** Which permission a given target status requires (turf); gaming uses gaming.manage_bookings. */
const PERM_FOR: Record<string, PermissionKey> = {
  CANCELLED: "bookings.cancel",
  REJECTED: "bookings.cancel",
  CHECKED_IN: "bookings.checkin",
  IN_PROGRESS: "bookings.checkin",
  COMPLETED: "bookings.checkin",
  NO_SHOW: "bookings.checkin",
  REFUND_PENDING: "payments.refund",
  REFUNDED: "payments.refund",
};

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireStaff();
  const { to, note } = await parseBody(req, z.object({ to: z.enum(BOOKING_STATUSES), note: z.string().max(500).optional() }));
  const b = await db.booking.findUnique({ where: { id } });
  if (!b) throw notFound("Booking");
  const needed: PermissionKey = b.type === "GAMING" && !["REFUND_PENDING", "REFUNDED"].includes(to) ? "gaming.manage_bookings" : PERM_FOR[to] ?? "bookings.edit";
  if (!can(user, needed)) throw forbidden();
  const u = await changeStatus(id, to, user.id, note);
  await emitWebhook("booking.status_changed", { id, code: u.code, from: b.status, to });
  return ok({ status: u.status });
});
