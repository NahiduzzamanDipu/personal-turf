import { requirePermission } from "@/lib/auth";
import { toErrorResponse } from "@/lib/api";
import { db } from "@/lib/db";
import { bookingWhere, toCsv } from "@/server/admin/bookings";
import { bookingTypesFor } from "@/server/admin/scope";
import { formatDate, formatTime, todayLocal } from "@/lib/time";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** CSV export (opens in Excel; UTF-8 BOM for Bengali names). */
export async function GET(req: Request) {
  try {
    const user = await requirePermission("bookings.view", "gaming.view");
    const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
    const rows = await db.booking.findMany({ where: bookingWhere(sp, bookingTypesFor(user)), orderBy: { startsAt: "asc" }, take: 20000, include: { customer: true } });
    const csv = toCsv([
      ["Booking ID", "Type", "Resource", "Game", "Date", "Start", "End", "Minutes", "Customer", "Phone", "Status", "Payment", "Subtotal", "Discount", "Total", "Paid", "Refunded", "Due", "Source", "Created"],
      ...rows.map((b) => [b.code, b.type, b.resourceName, b.gameName, formatDate(b.startsAt), formatTime(b.startsAt), formatTime(b.endsAt), b.durationMinutes, b.customer.name, b.customer.phone, b.status, b.paymentStatus, b.subtotal, b.discount, b.total, b.amountPaid, b.amountRefunded, Math.max(0, b.total - b.amountPaid + b.amountRefunded), b.source, b.createdAt.toISOString()]),
    ]);
    await audit(user.id, "bookings.export", "Booking", null, { count: rows.length, filters: sp });
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bookings-${todayLocal()}.csv"` } });
  } catch (e) {
    return toErrorResponse(e);
  }
}
