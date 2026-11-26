import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { updateStaff } from "@/server/staff";

export const PATCH = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requirePermission("staff.manage");
  const b = await parseBody(req, z.object({ name: z.string().trim().min(2).max(80).optional(), roleKey: z.string().max(40).optional(), isActive: z.boolean().optional(), password: z.string().min(8).max(200).optional() }));
  await updateStaff(user, (await params).id, b);
  return ok({ updated: true });
});
