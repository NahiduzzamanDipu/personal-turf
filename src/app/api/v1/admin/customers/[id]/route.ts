import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export const PATCH = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requirePermission("customers.manage");
  const b = await parseBody(
    req,
    z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120).or(z.literal("")),
      status: z.enum(["ACTIVE", "VIP", "BLOCKED"]),
      tags: z.string().max(300),
      notes: z.string().max(2000),
      smsConsent: z.boolean(),
    }),
  );
  await db.customer.update({ where: { id }, data: { ...b, email: b.email || null, tags: b.tags.split(",").map((t) => t.trim()).filter(Boolean).join(",") } });
  await db.customerActivity.create({ data: { customerId: id, type: "PROFILE_UPDATED", message: `Profile updated by ${user.name}` } });
  await audit(user.id, "customer.update", "Customer", id, { status: b.status, tags: b.tags });
  return ok({ id });
});
