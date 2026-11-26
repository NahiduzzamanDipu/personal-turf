import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { can, requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { forbidden, notFound } from "@/lib/errors";
import { audit } from "@/lib/audit";

/** PATCH notes / players on a booking. */
export const PATCH = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireStaff();
  const b = await db.booking.findUnique({ where: { id } });
  if (!b) throw notFound("Booking");
  if (!can(user, b.type === "GAMING" ? "gaming.manage_bookings" : "bookings.edit")) throw forbidden();
  const body = await parseBody(req, z.object({ internalNote: z.string().max(2000).nullish(), customerNote: z.string().max(500).nullish(), players: z.number().int().min(1).max(30).nullish() }));
  const u = await db.booking.update({ where: { id }, data: body });
  await audit(user.id, "booking.update", "Booking", id, { fields: Object.keys(body) });
  return ok({ id: u.id });
});
