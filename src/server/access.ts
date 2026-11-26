import { db } from "@/lib/db";
import { can, getCurrentUser, type CurrentUser } from "@/lib/auth";
import { verifyToken } from "@/lib/crypto";
import { notFound } from "@/lib/errors";

export type BookingActor = { kind: "staff"; user: CurrentUser } | { kind: "owner"; customerId: string; user: CurrentUser | null };

/**
 * Who may act on a booking:
 *  - staff with bookings.view (or gaming.view for gaming)
 *  - the signed-in customer who owns it
 *  - a guest holding a signed access token for this booking (issued at checkout or via code+phone lookup)
 * Anything else gets a 404 so booking IDs can't be probed.
 */
export async function authorizeBooking(bookingId: string, accessToken?: string | null): Promise<BookingActor & { booking: NonNullable<Awaited<ReturnType<typeof db.booking.findUnique>>> }> {
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking");
  const user = await getCurrentUser();
  if (user?.isStaff && can(user, booking.type === "GAMING" ? "gaming.view" : "bookings.view")) return { kind: "staff", user, booking };
  if (user?.customerId && user.customerId === booking.customerId) return { kind: "owner", customerId: booking.customerId, user, booking };
  if (accessToken) {
    const t = verifyToken<{ b: string }>(accessToken);
    if (t?.b === booking.id) return { kind: "owner", customerId: booking.customerId, user, booking };
  }
  throw notFound("Booking");
}
