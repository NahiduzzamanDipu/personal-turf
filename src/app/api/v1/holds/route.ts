import { clientIp, handler, ok, parseBody, searchParams } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { createHold, releaseHold } from "@/server/bookings/engine";
import { holdSchema } from "@/server/schemas";

/** POST: lock slots during checkout (expires automatically). */
export const POST = handler(async (req) => {
  await rateLimit(`hold:${await clientIp()}`, 30, 600);
  const body = await parseBody(req, holdSchema);
  return ok(await createHold(body), 201);
});

/** DELETE ?token=…: release a lock early (customer changed their mind). */
export const DELETE = handler(async (req) => {
  const token = searchParams(req).get("token");
  if (token) await releaseHold(token);
  return ok({ released: true });
});
