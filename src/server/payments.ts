import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { humanCode } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { notify } from "./notifications";
import { paymentStatusFor, changeStatus } from "./bookings/engine";
import type { BookingStatus } from "./bookings/status";

async function recalc(bookingId: string) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const [paid, refunded] = await Promise.all([
    db.payment.aggregate({ where: { bookingId, status: "COMPLETED" }, _sum: { amount: true } }),
    db.refund.aggregate({ where: { bookingId, status: "COMPLETED" }, _sum: { amount: true } }),
  ]);
  const amountPaid = paid._sum.amount ?? 0;
  const amountRefunded = refunded._sum.amount ?? 0;
  return db.booking.update({ where: { id: bookingId }, data: { amountPaid, amountRefunded, paymentStatus: paymentStatusFor(b.total, amountPaid, amountRefunded) } });
}

/** Staff records a payment (full, partial or advance). Auto-confirms pending bookings once the deposit is covered. */
export async function recordPayment(input: { bookingId: string; amount: number; method: string; transactionId?: string | null; note?: string | null; actorId: string }) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw badRequest("Amount must be a positive whole number");
  const b = await db.booking.findUnique({ where: { id: input.bookingId } });
  if (!b) throw notFound("Booking");
  const due = b.total - (b.amountPaid - b.amountRefunded);
  if (input.amount > due) throw badRequest(`Amount exceeds the due balance (৳${due})`);
  const p = await db.payment.create({
    data: {
      bookingId: b.id,
      customerId: b.customerId,
      amount: input.amount,
      method: input.method,
      status: "COMPLETED",
      transactionId: input.transactionId || null,
      note: input.note || null,
      receiptNo: humanCode("RC", 8),
      recordedById: input.actorId,
      verifiedAt: new Date(),
    },
  });
  const updated = await recalc(b.id);
  await audit(input.actorId, "payment.record", "Booking", b.id, { amount: input.amount, method: input.method, receipt: p.receiptNo });
  await notify(updated.paymentStatus === "PAID" ? "payment.received" : "payment.partial", { bookingId: b.id, dedupeSuffix: `:${p.id}` });
  if ((["PENDING", "AWAITING_PAYMENT"] as BookingStatus[]).includes(b.status as BookingStatus) && updated.amountPaid >= Math.max(1, b.depositRequired)) {
    await changeStatus(b.id, "CONFIRMED", input.actorId, "Auto-confirmed after payment");
  }
  return p;
}

/** Staff verifies a TrxID the customer submitted at checkout. */
export async function verifyPayment(paymentId: string, actorId: string, approve: boolean, note?: string) {
  const p = await db.payment.findUnique({ where: { id: paymentId } });
  if (!p || !p.bookingId) throw notFound("Payment");
  if (p.status !== "PENDING_VERIFICATION") throw badRequest("Payment is not awaiting verification");
  await db.payment.update({ where: { id: paymentId }, data: { status: approve ? "COMPLETED" : "FAILED", verifiedAt: new Date(), recordedById: actorId, note: note ?? p.note } });
  const b = await recalc(p.bookingId);
  await audit(actorId, approve ? "payment.verify" : "payment.reject", "Payment", paymentId);
  if (approve) {
    await notify(b.paymentStatus === "PAID" ? "payment.received" : "payment.partial", { bookingId: b.id, dedupeSuffix: `:${p.id}` });
    if (["PENDING", "AWAITING_PAYMENT"].includes(b.status) && b.amountPaid >= Math.max(1, b.depositRequired)) await changeStatus(b.id, "CONFIRMED", actorId, "Confirmed after payment verification");
  }
  return b;
}

export async function createRefund(input: { bookingId: string; amount: number; method: string; reason?: string; actorId: string; complete?: boolean; transactionId?: string }) {
  const b = await db.booking.findUnique({ where: { id: input.bookingId } });
  if (!b) throw notFound("Booking");
  const refundable = b.amountPaid - b.amountRefunded;
  if (input.amount <= 0 || input.amount > refundable) throw badRequest(`Refund must be between ৳1 and ৳${refundable}`);
  const r = await db.refund.create({
    data: {
      bookingId: b.id,
      amount: input.amount,
      method: input.method,
      reason: input.reason,
      status: input.complete ? "COMPLETED" : "PENDING",
      transactionId: input.transactionId,
      processedById: input.complete ? input.actorId : null,
      processedAt: input.complete ? new Date() : null,
    },
  });
  await audit(input.actorId, "refund.create", "Booking", b.id, { amount: input.amount, complete: !!input.complete });
  if (input.complete) await completeRefundSideEffects(b.id, input.actorId);
  else if (b.status !== "REFUND_PENDING" && ["CANCELLED", "REJECTED", "NO_SHOW", "COMPLETED"].includes(b.status)) await changeStatus(b.id, "REFUND_PENDING", input.actorId);
  return r;
}

export async function completeRefund(refundId: string, actorId: string, transactionId?: string) {
  const r = await db.refund.findUnique({ where: { id: refundId } });
  if (!r) throw notFound("Refund");
  if (r.status !== "PENDING") throw badRequest("Refund already processed");
  await db.refund.update({ where: { id: refundId }, data: { status: "COMPLETED", processedAt: new Date(), processedById: actorId, transactionId } });
  await audit(actorId, "refund.complete", "Refund", refundId);
  await completeRefundSideEffects(r.bookingId, actorId);
}

async function completeRefundSideEffects(bookingId: string, actorId: string) {
  const b = await recalc(bookingId);
  if (b.paymentStatus === "REFUNDED") {
    if (b.status !== "REFUND_PENDING" && ["CANCELLED", "REJECTED", "NO_SHOW", "COMPLETED"].includes(b.status)) await changeStatus(bookingId, "REFUND_PENDING", actorId);
    const now = await db.booking.findUniqueOrThrow({ where: { id: bookingId } });
    if (now.status === "REFUND_PENDING") await changeStatus(bookingId, "REFUNDED", actorId);
  } else {
    await notify("refund.completed", { bookingId, dedupeSuffix: `:${Date.now()}` });
  }
}
