import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { setRolePermissions } from "@/server/staff";

export const PUT = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requirePermission("staff.manage");
  const { permissions } = await parseBody(req, z.object({ permissions: z.array(z.string().max(60)).max(100) }));
  await setRolePermissions(user, (await params).id, permissions);
  return ok({ saved: true });
});
