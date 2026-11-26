import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { createStaff } from "@/server/staff";

export const POST = handler(async (req) => {
  const user = await requirePermission("staff.manage");
  const b = await parseBody(req, z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(120), phone: z.string().max(20).optional(), roleKey: z.string().min(2).max(40), password: z.string().min(8).max(200) }));
  return ok({ id: await createStaff(user, b) }, 201);
});
