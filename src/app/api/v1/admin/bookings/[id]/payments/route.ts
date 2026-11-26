import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { recordPayment } from "@/server/payments";
import { emitWebhook } from "@/server/webhooks";

const METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "GATEWAY", "OTHER"] as const;

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requirePermission("payments.record");
  const b = await parseBody(req, z.object({ amount: z.number().int().positive(), method: z.enum(METHODS), transactionId: z.string().trim().max(64).optional(), note: z.string().max(300).optional() }));
  const p = await recordPayment({ bookingId: id, ...b, actorId: user.id });
  await emitWebhook("payment.recorded", { bookingId: id, amount: p.amount, method: p.method, receiptNo: p.receiptNo });
  return ok({ id: p.id, receiptNo: p.receiptNo }, 201);
});
