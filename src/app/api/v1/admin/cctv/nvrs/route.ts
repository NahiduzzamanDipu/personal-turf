import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { createNvr, listNvrs } from "@/server/cctv";

const nvrSchema = z.object({
  name: z.string().trim().min(2).max(80),
  host: z.string().trim().min(3).max(253),
  port: z.number().int().min(1).max(65535),
  protocol: z.enum(["http", "https"]),
  username: z.string().trim().min(1).max(64),
  password: z.string().max(128).optional(),
  timeMode: z.enum(["local", "utc"]).optional(),
});

export const GET = handler(async () => {
  await requirePermission("cctv.devices");
  return ok(await listNvrs());
});

export const POST = handler(async (req) => {
  const user = await requirePermission("cctv.devices");
  const body = await parseBody(req, nvrSchema);
  return ok({ id: await createNvr(body, user.id) }, 201);
});
