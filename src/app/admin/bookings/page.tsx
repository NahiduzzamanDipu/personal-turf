import Link from "next/link";
import { Download, Gamepad2, MapPin, Plus } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { listBookings } from "@/server/admin/bookings";
import { bookingTypesFor } from "@/server/admin/scope";
import { BOOKING_STATUSES, STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";
import { Badge, EmptyState, LinkButton, PageHeader, buttonClass, cn } from "@/components/ui";
import { FilterBar } from "@/components/admin/filter-bar";
import { formatBDT } from "@/lib/money";
import { formatDate, formatRange } from "@/lib/time";

export const metadata = { title: "Bookings" };

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await pageGuard("bookings.view", "gaming.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const types = bookingTypesFor(user);
  const [data, resources] = await Promise.all([
    listBookings(sp, types, page),
    Promise.all([db.facility.findMany({ where: { isBookable: true } }), db.gamingSetup.findMany()]),
  ]);
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const qs = (p: number) => {
    const n = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    n.set("page", String(p));
    return `?${n}`;
  };
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle={`${data.total} bookings · ${formatBDT(data.sumTotal)} booked · ${formatBDT(data.sumPaid)} collected`}
        actions={
          <>
            <a href={`/api/v1/admin/bookings/export?${exportQs}`} className={buttonClass("secondary", "md")}><Download className="h-4 w-4" /> Export CSV</a>
            {(can(user, "bookings.create") || can(user, "gaming.manage_bookings")) && <LinkButton href="/admin/bookings/new"><Plus className="h-4 w-4" /> New</LinkButton>}
          </>
        }
      />
      <FilterBar
        searchPlaceholder="Booking ID, customer name or phone"
        filters={[
          { key: "from", label: "From", type: "date" },
          { key: "to", label: "To", type: "date" },
          { key: "type", label: "Type", type: "select", options: types.map((t) => ({ value: t, label: t === "TURF" ? "Turf" : "Gaming" })) },
          { key: "resourceId", label: "Turf / setup", type: "select", options: [...resources[0], ...resources[1]].map((r) => ({ value: r.id, label: r.name })) },
          { key: "status", label: "Status", type: "select", options: BOOKING_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })) },
          { key: "payment", label: "Payment", type: "select", options: ["UNPAID", "PARTIAL", "PAID", "REFUND_PENDING", "REFUNDED"].map((s) => ({ value: s, label: s.replace("_", " ").toLowerCase() })) },
          { key: "source", label: "Source", type: "select", options: ["WEB", "ADMIN", "PHONE", "WALK_IN", "API"].map((s) => ({ value: s, label: s.replace("_", " ").toLowerCase() })) },
        ]}
      />
      {!data.rows.length ? (
        <EmptyState icon={<MapPin className="h-5 w-5" />} title="No bookings match" body="Adjust the filters or create a booking manually." />
      ) : (
        <>
          <ul className="grid gap-2 md:hidden">
            {data.rows.map((b) => (
              <li key={b.id}>
                <Link href={`/admin/bookings/${b.id}`} className="card flex items-start gap-3 p-3.5">
                  <span className="mt-0.5 text-neon">{b.type === "TURF" ? <MapPin className="h-4 w-4" /> : <Gamepad2 className="h-4 w-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2"><p className="truncate font-medium">{b.customer.name}</p><span className="text-sm font-semibold">{formatBDT(b.total)}</span></div>
                    <p className="truncate text-xs text-muted">{b.resourceName} · {formatDate(b.startsAt)} · {formatRange(b.startsAt, b.endsAt)}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5"><Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge><Badge>{b.paymentStatus.toLowerCase()}</Badge><span className="font-mono text-[11px] text-muted">{b.code}</span></div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-line/70 text-left text-xs text-muted">
                <tr><th className="px-4 py-3 font-medium">Booking</th><th className="px-4 py-3 font-medium">Customer</th><th className="px-4 py-3 font-medium">Resource</th><th className="px-4 py-3 font-medium">When</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Total / Paid</th></tr>
              </thead>
              <tbody className="divide-y divide-line/50">
                {data.rows.map((b) => (
                  <tr key={b.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3"><Link href={`/admin/bookings/${b.id}`} className="font-mono font-medium text-neon hover:underline">{b.code}</Link><p className="text-xs text-muted">{b.source.toLowerCase()}</p></td>
                    <td className="px-4 py-3"><p className="font-medium">{b.customer.name}</p><p className="text-xs text-muted">{b.customer.phone}</p></td>
                    <td className="px-4 py-3">{b.resourceName}{b.gameName && <p className="text-xs text-muted">{b.gameName}</p>}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(b.startsAt)}<p className="text-xs text-muted">{formatRange(b.startsAt, b.endsAt)}</p></td>
                    <td className="px-4 py-3"><Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge></td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatBDT(b.total)}<p className={cn("text-xs", b.paymentStatus === "PAID" ? "text-ok" : "text-muted")}>{formatBDT(b.amountPaid)}</p></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted">
              <span>Page {page} of {pages}</span>
              <div className="flex gap-2">
                {page > 1 && <Link className={buttonClass("secondary", "sm")} href={qs(page - 1)}>Previous</Link>}
                {page < pages && <Link className={buttonClass("secondary", "sm")} href={qs(page + 1)}>Next</Link>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
