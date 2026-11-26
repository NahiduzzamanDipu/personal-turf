import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { testNvr, updateNvr } from "@/server/cctv";

const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  host: z.string().trim().min(3).max(253).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  protocol: z.enum(["http", "https"]).optional(),
  username: z.string().trim().min(1).max(64).optional(),
  password: z.string().max(128).optional(),
  timeMode: z.enum(["local", "utc"]).optional(),
  isActive: z.boolean().optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handler(async (req, { params }: Ctx) => {
  const user = await requirePermission("cctv.devices");
  await updateNvr((await params).id, await parseBody(req, schema), user.id);
  return ok({ updated: true });
});

/** POST = test connection + capability detection + channel sync. */
export const POST = handler(async (_req, { params }: Ctx) => {
  const user = await requirePermission("cctv.devices");
  return ok(await testNvr((await params).id, user.id));
});

export const DELETE = handler(async (_req, { params }: Ctx) => {
  const user = await requirePermission("cctv.devices");
  const { id } = await params;
  await db.nvrDevice.delete({ where: { id } });
  await audit(user.id, "nvr.delete", "NvrDevice", id);
  return ok({ deleted: true });
});
