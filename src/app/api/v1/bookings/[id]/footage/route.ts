import { z } from "zod";
import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { authorizeBooking } from "@/server/access";
import { createFootageRequest } from "@/server/footage";
import { forbidden } from "@/lib/errors";

const schema = z.object({
  access: z.string().optional(),
  segment: z.enum(["FULL", "FIRST_HALF", "SECOND_HALF", "CUSTOM"]),
  customStart: z.string().datetime().optional(),
  customEnd: z.string().datetime().optional(),
  channelIds: z.array(z.string()).max(8).optional(),
  note: z.string().max(500).optional(),
});

/** Customer requests CCTV footage for their own completed turf booking. */
export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  await rateLimit(`footage:${await clientIp()}`, 10, 3600);
  const { id } = await params;
  const b = await parseBody(req, schema);
  const actor = await authorizeBooking(id, b.access);
  if (actor.kind !== "owner") throw forbidden("Only the customer who made the booking can request footage");
  const fr = await createFootageRequest({ bookingId: id, customerId: actor.customerId, segment: b.segment, customStart: b.customStart, customEnd: b.customEnd, channelIds: b.channelIds, note: b.note });
  return ok({ id: fr.id, status: fr.status }, 201);
});
