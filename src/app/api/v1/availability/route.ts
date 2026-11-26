import { handler, ok, searchParams } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { getAvailability } from "@/server/bookings/engine";
import { todayLocal } from "@/lib/time";

export const dynamic = "force-dynamic";

/** GET /api/v1/availability?type=TURF&resourceId=…&date=YYYY-MM-DD[&holdToken=…] */
export const GET = handler(async (req) => {
  const p = searchParams(req);
  const type = p.get("type");
  const resourceId = p.get("resourceId");
  if (type !== "TURF" && type !== "GAMING") throw badRequest("type must be TURF or GAMING");
  if (!resourceId) throw badRequest("resourceId is required");
  const data = await getAvailability(type, resourceId, p.get("date") ?? todayLocal(), { holdToken: p.get("holdToken") ?? undefined });
  return ok(data);
});
