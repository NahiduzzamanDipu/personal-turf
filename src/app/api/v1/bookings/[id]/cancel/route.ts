import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { authorizeBooking } from "@/server/access";
import { customerCancel } from "@/server/bookings/engine";
import { forbidden } from "@/lib/errors";

/** Customer self-cancel (owner or guest token). Staff use the admin status endpoint. */
export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const b = await parseBody(req, z.object({ access: z.string().optional(), reason: z.string().max(300).optional() }));
  const actor = await authorizeBooking(id, b.access);
  if (actor.kind !== "owner") throw forbidden("Use the admin panel to cancel on behalf of a customer");
  const r = await customerCancel(id, actor.customerId, b.reason);
  return ok({ status: r.status });
});
