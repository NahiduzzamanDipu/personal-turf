import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { createRefund } from "@/server/payments";

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requirePermission("payments.refund");
  const b = await parseBody(req, z.object({ amount: z.number().int().positive(), method: z.string().min(2).max(20), reason: z.string().max(300).optional(), complete: z.boolean().optional(), transactionId: z.string().max(64).optional() }));
  const r = await createRefund({ bookingId: id, ...b, actorId: user.id });
  return ok({ id: r.id, status: r.status }, 201);
});
