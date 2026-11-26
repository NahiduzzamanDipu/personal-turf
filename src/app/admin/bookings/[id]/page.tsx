import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, User } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { getBookingDetail } from "@/server/bookings/engine";
import { STATUS_LABEL, TRANSITIONS, type BookingStatus } from "@/server/bookings/status";
import { BookingSummary } from "@/components/booking/booking-detail";
import { BookingActions } from "@/components/admin/booking-actions";
import { Badge, Card } from "@/components/ui";
import { formatBDT } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { getBusiness } from "@/lib/settings";

export const metadata = { title: "Booking" };

export default async function AdminBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await pageGuard("bookings.view", "gaming.view");
  const { id } = await params;
  const [b, biz] = await Promise.all([getBookingDetail(id), getBusiness()]);
  if (!b) notFound();
  if (b.type === "TURF" && !can(user, "bookings.view")) notFound();
  const gaming = b.type === "GAMING";
  const statusPerm = gaming ? can(user, "gaming.manage_bookings") : can(user, "bookings.edit") || can(user, "bookings.checkin") || can(user, "bookings.cancel");
  const net = b.amountPaid - b.amountRefunded;
  return (
    <div className="mx-auto max-w-5xl">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href="/admin/bookings" className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Bookings</Link>
        <Link href={`/admin/customers/${b.customerId}`} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"><User className="h-4 w-4" /> Customer profile</Link>
      </div>
      <div className="mb-4 hidden print:block">
        <p className="text-xl font-bold">{biz["business.name"]}</p>
        <p className="text-sm">{biz["business.address"]} · {biz["business.phone"]}</p>
        <p className="mt-2 text-sm">Receipt printed {formatDateTime(new Date())}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <BookingSummary b={b} showInternal />
          <Card className="p-5">
            <p className="mb-3 font-semibold">Payments</p>
            {b.payments.length ? (
              <ul className="divide-y divide-line/60 text-sm">
                {b.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div><p className="font-medium">{formatBDT(p.amount)} · {p.method}</p><p className="text-xs text-muted">{formatDateTime(p.createdAt)} · {p.receiptNo}{p.transactionId ? ` · TrxID ${p.transactionId}` : ""}</p></div>
                    <Badge tone={p.status === "COMPLETED" ? "green" : p.status === "FAILED" ? "red" : "orange"}>{p.status.replace("_", " ").toLowerCase()}</Badge>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No payments yet.</p>}
            {b.refunds.length > 0 && (
              <>
                <p className="mb-2 mt-4 text-sm font-semibold">Refunds</p>
                <ul className="divide-y divide-line/60 text-sm">
                  {b.refunds.map((r) => <li key={r.id} className="flex justify-between py-2"><span>{formatBDT(r.amount)} · {r.method}{r.reason ? ` · ${r.reason}` : ""}</span><Badge tone={r.status === "COMPLETED" ? "blue" : "orange"}>{r.status.toLowerCase()}</Badge></li>)}
                </ul>
              </>
            )}
          </Card>
          <Card className="no-print p-5">
            <p className="mb-3 font-semibold">History</p>
            <ol className="space-y-3 border-l border-line/70 pl-4 text-sm">
              {b.history.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-neon" />
                  <p className="font-medium">{h.fromStatus && h.fromStatus !== h.toStatus ? `${STATUS_LABEL[h.fromStatus as BookingStatus]} → ` : ""}{STATUS_LABEL[h.toStatus as BookingStatus] ?? h.toStatus}</p>
                  <p className="text-xs text-muted">{formatDateTime(h.createdAt)}{h.note ? ` · ${h.note}` : ""}</p>
                </li>
              ))}
            </ol>
          </Card>
          {b.footageRequests.length > 0 && (
            <Card className="no-print p-5">
              <p className="mb-3 font-semibold">Footage requests</p>
              {b.footageRequests.map((f) => <p key={f.id} className="text-sm"><Link className="text-neon hover:underline" href="/admin/cctv">{f.segment.toLowerCase()} · {f.status.toLowerCase()}</Link> <span className="text-muted">({formatDateTime(f.createdAt)})</span></p>)}
            </Card>
          )}
        </div>
        <div className="no-print">
          <BookingActions
            id={b.id}
            type={b.type}
            resourceId={b.resourceId}
            slotCount={b.items.length}
            transitions={statusPerm ? TRANSITIONS[b.status as BookingStatus] : []}
            due={Math.max(0, b.total - net)}
            refundable={net}
            internalNote={b.internalNote}
            perms={{ status: statusPerm, pay: can(user, "payments.record"), refund: can(user, "payments.refund"), edit: gaming ? can(user, "gaming.manage_bookings") : can(user, "bookings.edit") }}
            pendingPayments={b.payments.filter((p) => p.status === "PENDING_VERIFICATION").map((p) => ({ id: p.id, amount: p.amount, method: p.method, transactionId: p.transactionId }))}
            pendingRefunds={b.refunds.filter((r) => r.status === "PENDING").map((r) => ({ id: r.id, amount: r.amount, method: r.method }))}
          />
        </div>
      </div>
    </div>
  );
}
