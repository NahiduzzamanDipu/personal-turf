import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { verifyPayment } from "@/server/payments";

/** Approve or reject a customer-submitted TrxID. */
export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requirePermission("payments.record");
  const { approve, note } = await parseBody(req, z.object({ approve: z.boolean(), note: z.string().max(300).optional() }));
  const b = await verifyPayment(id, user.id, approve, note);
  return ok({ bookingStatus: b.status, paymentStatus: b.paymentStatus });
});
