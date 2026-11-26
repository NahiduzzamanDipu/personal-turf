import { requirePermission, can } from "@/lib/auth";
import { toErrorResponse } from "@/lib/api";
import { db } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import { toCsv } from "@/server/admin/bookings";
import { rangeToUtc } from "@/server/admin/stats";
import { formatDate, formatTime, isValidLocalDate, todayLocal, addDays } from "@/lib/time";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** CSV exports for reports: kind=bookings | payments. */
export async function GET(req: Request) {
  try {
    const user = await requirePermission("reports.view");
    const sp = new URL(req.url).searchParams;
    const to = isValidLocalDate(sp.get("to") ?? "") ? sp.get("to")! : todayLocal();
    const from = isValidLocalDate(sp.get("from") ?? "") ? sp.get("from")! : addDays(to, -29);
    const span = rangeToUtc({ from, to });
    const type = sp.get("type") === "TURF" || sp.get("type") === "GAMING" ? sp.get("type")! : undefined;
    const kind = sp.get("kind") === "payments" ? "payments" : "bookings";
    let csv: string;
    if (kind === "payments") {
      if (!can(user, "reports.financial")) throw forbidden();
      const rows = await db.payment.findMany({ where: { createdAt: span, ...(type ? { booking: { type } } : {}) }, orderBy: { createdAt: "asc" }, include: { booking: { select: { code: true, type: true, resourceName: true } }, customer: { select: { name: true, phone: true } } } });
      csv = toCsv([["Receipt", "Date", "Time", "Booking", "Type", "Resource", "Customer", "Phone", "Method", "Amount", "Status", "TrxID"], ...rows.map((p) => [p.receiptNo, formatDate(p.createdAt), formatTime(p.createdAt), p.booking?.code, p.booking?.type, p.booking?.resourceName, p.customer?.name, p.customer?.phone, p.method, p.amount, p.status, p.transactionId])]);
    } else {
      const rows = await db.booking.findMany({ where: { startsAt: span, ...(type ? { type } : {}), ...(sp.get("resourceId") ? { resourceId: sp.get("resourceId")! } : {}) }, orderBy: { startsAt: "asc" }, include: { customer: true } });
      csv = toCsv([["Booking", "Type", "Resource", "Game", "Date", "Start", "End", "Customer", "Phone", "Status", "Total", "Paid", "Refunded", "Source"], ...rows.map((b) => [b.code, b.type, b.resourceName, b.gameName, formatDate(b.startsAt), formatTime(b.startsAt), formatTime(b.endsAt), b.customer.name, b.customer.phone, b.status, b.total, b.amountPaid, b.amountRefunded, b.source])]);
    }
    await audit(user.id, "report.export", "Report", kind, { from, to, type });
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${kind}-${from}-to-${to}.csv"` } });
  } catch (e) {
    return toErrorResponse(e);
  }
}
