import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { customerStats } from "@/server/customers";
import { Badge, Card, Stat } from "@/components/ui";
import { CustomerEditor } from "@/components/admin/customer-editor";
import { formatBDT } from "@/lib/money";
import { formatDate, formatDateTime, formatRange } from "@/lib/time";
import { STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await pageGuard("customers.view");
  const { id } = await params;
  const c = await db.customer.findUnique({
    where: { id },
    include: {
      bookings: { orderBy: { startsAt: "desc" }, take: 50 },
      payments: { orderBy: { createdAt: "desc" }, take: 30 },
      activities: { orderBy: { createdAt: "desc" }, take: 30 },
      footageRequests: { orderBy: { createdAt: "desc" }, take: 10 },
      registrations: { include: { event: true } },
    },
  });
  if (!c) notFound();
  const stats = await customerStats(id);
  const refunds = await db.refund.findMany({ where: { booking: { customerId: id } }, orderBy: { createdAt: "desc" } });
  const cancelled = c.bookings.filter((b) => ["CANCELLED", "REJECTED", "NO_SHOW"].includes(b.status));
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href="/admin/customers" className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Customers</Link>
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-neon/15 text-xl font-semibold text-neon">{c.name.slice(0, 1).toUpperCase()}</span>
        <div>
          <h1 className="h-display text-2xl">{c.name}</h1>
          <p className="text-sm text-muted">{c.phone}{c.email ? ` · ${c.email}` : ""} · since {formatDate(c.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={c.status === "VIP" ? "orange" : c.status === "BLOCKED" ? "red" : "green"}>{c.status.toLowerCase()}</Badge>
          {c.tags.split(",").filter(Boolean).map((t) => <Badge key={t}>{t}</Badge>)}
          {c.smsConsent && <Badge tone="blue">promo SMS ok</Badge>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Bookings" value={stats.totalBookings} sub={stats.totalBookings > 1 ? "Repeat customer" : "First-timer"} />
        <Stat label="Total spent" value={formatBDT(stats.totalSpent)} />
        <Stat label="Last booking" value={stats.lastBooking ? formatDate(stats.lastBooking) : "—"} />
        <Stat label="Preferred" value={<span className="text-base">{stats.preferredFacility ?? "—"}</span>} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <Card className="p-5">
            <p className="mb-3 font-semibold">Booking history</p>
            {c.bookings.length ? (
              <ul className="divide-y divide-line/60 text-sm">
                {c.bookings.map((b) => (
                  <li key={b.id}><Link href={`/admin/bookings/${b.id}`} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate font-medium">{b.resourceName}{b.gameName ? ` · ${b.gameName}` : ""}</p><p className="text-xs text-muted">{b.code} · {formatDate(b.startsAt)} · {formatRange(b.startsAt, b.endsAt)} · {formatBDT(b.total)}</p></div><Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge></Link></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No bookings.</p>}
          </Card>
          {can(user, "payments.view") && (
            <Card className="p-5">
              <p className="mb-3 font-semibold">Payments & refunds</p>
              <ul className="divide-y divide-line/60 text-sm">
                {c.payments.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{formatDateTime(p.createdAt)} · {p.method} · {p.receiptNo}</span><span className={p.status === "COMPLETED" ? "" : "text-muted"}>{formatBDT(p.amount)}</span></li>)}
                {refunds.map((r) => <li key={r.id} className="flex justify-between py-2 text-info"><span>Refund · {r.status.toLowerCase()} · {formatDateTime(r.createdAt)}</span><span>−{formatBDT(r.amount)}</span></li>)}
                {!c.payments.length && !refunds.length && <li className="py-2 text-muted">None yet.</li>}
              </ul>
              {cancelled.length > 0 && <p className="mt-3 text-xs text-muted">{cancelled.length} cancelled / rejected / no-show booking{cancelled.length > 1 ? "s" : ""}.</p>}
            </Card>
          )}
          {c.registrations.length > 0 && (
            <Card className="p-5"><p className="mb-3 font-semibold">Events</p>{c.registrations.map((r) => <p key={r.id} className="text-sm">{r.event.title} · {r.status.toLowerCase()}{r.teamName ? ` · ${r.teamName}` : ""}</p>)}</Card>
          )}
        </div>
        <div className="space-y-5">
          {can(user, "customers.manage") && <CustomerEditor id={c.id} initial={{ name: c.name, email: c.email ?? "", status: c.status, tags: c.tags, notes: c.notes ?? "", smsConsent: c.smsConsent }} />}
          <Card className="p-5">
            <p className="mb-3 font-semibold">Activity</p>
            <ol className="space-y-3 border-l border-line/70 pl-4 text-sm">
              {c.activities.map((a) => <li key={a.id} className="relative"><span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-line" /><p>{a.message}</p><p className="text-xs text-muted">{formatDateTime(a.createdAt)}</p></li>)}
              {!c.activities.length && <li className="text-muted">No activity yet.</li>}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
