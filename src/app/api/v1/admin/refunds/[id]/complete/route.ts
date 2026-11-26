import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { completeRefund } from "@/server/payments";

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requirePermission("payments.refund");
  const { transactionId } = await parseBody(req, z.object({ transactionId: z.string().max(64).optional() }));
  await completeRefund(id, user.id, transactionId);
  return ok({ completed: true });
});
