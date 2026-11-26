import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { setTurfCameras } from "@/server/cctv";

export const POST = handler(async (req) => {
  const user = await requirePermission("cctv.devices");
  const b = await parseBody(req, z.object({ facilityId: z.string(), channelIds: z.array(z.string()).max(32), primaryId: z.string().nullable() }));
  await setTurfCameras(b.facilityId, b.channelIds, b.primaryId, user.id);
  return ok({ saved: true });
});
