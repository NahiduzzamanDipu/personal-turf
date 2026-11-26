import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export const PATCH = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requirePermission("events.manage");
  const { id } = await params;
  const b = await parseBody(req, z.object({ status: z.enum(["PENDING", "CONFIRMED", "CANCELLED"]), amountPaid: z.number().int().min(0).optional() }));
  await db.eventRegistration.update({ where: { id }, data: b });
  await audit(user.id, "registration.update", "EventRegistration", id, b);
  return ok({ updated: true });
});
