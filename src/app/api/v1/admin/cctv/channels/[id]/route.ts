import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";

export const PATCH = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  await requirePermission("cctv.devices");
  const b = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80).optional(), isEnabled: z.boolean().optional() }));
  await db.cctvChannel.update({ where: { id: (await params).id }, data: b });
  return ok({ updated: true });
});
