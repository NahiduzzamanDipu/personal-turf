import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { can, getCurrentUser } from "@/lib/auth";
import { createBooking } from "@/server/bookings/engine";
import { bookingSchema } from "@/server/schemas";
import { getSetting } from "@/lib/settings";
import { forbidden, unauthorized } from "@/lib/errors";
import { signToken } from "@/lib/crypto";
import { emitWebhook } from "@/server/webhooks";

/** POST: create a booking (public checkout, or staff manual booking). */
export const POST = handler(async (req) => {
  const user = await getCurrentUser();
  const body = await parseBody(req, bookingSchema);
  const isStaff = !!user?.isStaff;
  if (isStaff && !can(user, body.type === "GAMING" ? "gaming.manage_bookings" : "bookings.create")) throw forbidden();
  if (!isStaff) {
    // Abuse protection on the public endpoint: per-IP and per-phone limits.
    await rateLimit(`book:ip:${await clientIp()}`, 12, 3600);
    await rateLimit(`book:phone:${body.customer.phone.replace(/\D/g, "").slice(-10)}`, 6, 3600);
    if ((await getSetting("booking.requireAccount")) && !user) throw unauthorized();
  }
  const booking = await createBooking({
    ...body,
    customer: { ...body.customer, email: body.customer.email || null, userId: !isStaff ? user?.id ?? null : null },
    source: isStaff ? body.source ?? "ADMIN" : "WEB",
    actorId: isStaff ? user!.id : null,
    initialStatus: isStaff ? body.initialStatus : undefined,
    staffOverride: isStaff,
  });
  await emitWebhook("booking.created", { id: booking.id, code: booking.code, type: booking.type, startsAt: booking.startsAt, total: booking.total });
  // Guest access token so the confirmation page can be reopened without an account.
  const access = signToken({ b: booking.id }, 60 * 60 * 24 * 30);
  return ok({ id: booking.id, code: booking.code, status: booking.status, access }, 201);
});
