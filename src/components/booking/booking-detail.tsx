import { CalendarDays, Clock, Gamepad2, MapPin, Receipt } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { formatBDT } from "@/lib/money";
import { formatDate, formatDateTime, formatDuration, formatRange } from "@/lib/time";
import { STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";
import type { getBookingDetail } from "@/server/bookings/engine";

type Detail = NonNullable<Awaited<ReturnType<typeof getBookingDetail>>>;

export function BookingSummary({ b, showInternal }: { b: Detail; showInternal?: boolean }) {
  const due = Math.max(0, b.total - (b.amountPaid - b.amountRefunded));
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 p-5">
        <div>
          <p className="text-xs text-muted">Booking ID</p>
          <p className="font-mono text-xl font-semibold text-neon">{b.code}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus] ?? b.status}</Badge>
          <Badge tone={b.paymentStatus === "PAID" ? "green" : b.paymentStatus === "PARTIAL" ? "orange" : b.paymentStatus.startsWith("REFUND") ? "blue" : "gray"}>{b.paymentStatus.replace("_", " ").toLowerCase()}</Badge>
        </div>
      </div>
      <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2">
        <Item icon={b.type === "TURF" ? <MapPin className="h-4 w-4" /> : <Gamepad2 className="h-4 w-4" />} k={b.type === "TURF" ? "Turf" : "Gaming setup"} v={b.resourceName + (b.gameName ? ` · ${b.gameName}` : "")} />
        <Item icon={<CalendarDays className="h-4 w-4" />} k="Date" v={formatDate(b.startsAt)} />
        <Item icon={<Clock className="h-4 w-4" />} k="Time" v={`${formatRange(b.startsAt, b.endsAt)} (${formatDuration(b.durationMinutes)})`} />
        <Item icon={<Receipt className="h-4 w-4" />} k="Customer" v={`${b.customer.name} · ${b.customer.phone}`} />
      </dl>
      <div className="border-t border-line/60 p-5 text-sm">
        <table className="w-full">
          <tbody className="[&_td]:py-1">
            {b.items.map((i) => (
              <tr key={i.id}><td className="text-muted">{formatRange(i.startsAt, i.endsAt)} <span className="text-xs">({i.priceLabel.toLowerCase().replace("_", "-")} · {formatBDT(i.unitPrice)}/hr)</span></td><td className="text-right">{formatBDT(i.amount)}</td></tr>
            ))}
            {b.discount > 0 && <tr><td className="text-muted">Discount {b.coupon ? `(${b.coupon.code})` : ""}</td><td className="text-right text-ok">−{formatBDT(b.discount)}</td></tr>}
            <tr className="border-t border-line/60 font-semibold"><td className="pt-2">Total</td><td className="pt-2 text-right">{formatBDT(b.total)}</td></tr>
            <tr><td className="text-muted">Paid</td><td className="text-right">{formatBDT(b.amountPaid)}</td></tr>
            {b.amountRefunded > 0 && <tr><td className="text-muted">Refunded</td><td className="text-right">{formatBDT(b.amountRefunded)}</td></tr>}
            <tr className="font-semibold"><td>Due</td><td className={due ? "text-right text-warn" : "text-right text-ok"}>{formatBDT(due)}</td></tr>
            {b.depositRequired > 0 && b.amountPaid < b.depositRequired && <tr><td className="text-xs text-warn" colSpan={2}>Advance of {formatBDT(b.depositRequired)} required to confirm</td></tr>}
          </tbody>
        </table>
      </div>
      {(b.customerNote || (showInternal && b.internalNote)) && (
        <div className="space-y-2 border-t border-line/60 p-5 text-sm">
          {b.customerNote && <p><span className="text-muted">Customer note:</span> {b.customerNote}</p>}
          {showInternal && b.internalNote && <p><span className="text-muted">Internal note:</span> {b.internalNote}</p>}
        </div>
      )}
      <p className="border-t border-line/60 px-5 py-3 text-xs text-muted">Booked {formatDateTime(b.createdAt)} via {b.source.toLowerCase().replace("_", " ")}</p>
    </Card>
  );
}

function Item({ icon, k, v }: { icon: React.ReactNode; k: string; v: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-neon">{icon}</span>
      <div><dt className="text-xs text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
    </div>
  );
}
