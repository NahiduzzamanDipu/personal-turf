import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { authorizeBooking } from "@/server/access";
import { reschedule } from "@/server/bookings/engine";
import { can } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { localDate } from "@/server/schemas";

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const b = await parseBody(req, z.object({ access: z.string().optional(), date: localDate, slotStarts: z.array(z.string().datetime()).min(1).max(24), resourceId: z.string().optional() }));
  const actor = await authorizeBooking(id, b.access);
  if (actor.kind === "staff") {
    if (!can(actor.user, actor.booking.type === "GAMING" ? "gaming.manage_bookings" : "bookings.edit")) throw forbidden();
    const r = await reschedule(id, { date: b.date, slotStarts: b.slotStarts, resourceId: b.resourceId }, { userId: actor.user.id });
    return ok({ id: r.id });
  }
  const r = await reschedule(id, { date: b.date, slotStarts: b.slotStarts }, { customerId: actor.customerId });
  return ok({ id: r.id });
});
