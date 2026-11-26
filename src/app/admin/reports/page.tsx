import { Download, Printer } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { defaultRange, reportData } from "@/server/admin/stats";
import { Card, PageHeader, Stat, buttonClass } from "@/components/ui";
import { FilterBar } from "@/components/admin/filter-bar";
import { BarChart, HourHeat, RankBars } from "@/components/admin/charts";
import { PrintButton } from "@/components/admin/print-button";
import { formatBDT } from "@/lib/money";
import { formatDate, isValidLocalDate } from "@/lib/time";

export const metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await pageGuard("reports.view");
  const fin = can(user, "reports.financial");
  const sp = await searchParams;
  const d = defaultRange(30);
  const range = { from: sp.from && isValidLocalDate(sp.from) ? sp.from : d.from, to: sp.to && isValidLocalDate(sp.to) ? sp.to : d.to };
  const type = sp.type === "TURF" || sp.type === "GAMING" ? sp.type : undefined;
  const [r, resources] = await Promise.all([reportData(range, { type, resourceId: sp.resourceId }), Promise.all([db.facility.findMany({ where: { isBookable: true } }), db.gamingSetup.findMany()])]);
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(type ? { type } : {}), ...(sp.resourceId ? { resourceId: sp.resourceId } : {}) });
  const s = r.summary;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & analytics"
        subtitle={`${formatDate(range.from)} – ${formatDate(range.to)}`}
        actions={
          <>
            <a href={`/api/v1/admin/reports/export?${qs}&kind=bookings`} className={buttonClass("secondary", "md")}><Download className="h-4 w-4" /> Bookings CSV</a>
            {fin && <a href={`/api/v1/admin/reports/export?${qs}&kind=payments`} className={buttonClass("secondary", "md")}><Download className="h-4 w-4" /> Payments CSV</a>}
            <PrintButton><Printer className="h-4 w-4" /> Print</PrintButton>
          </>
        }
      />
      <div className="no-print">
        <FilterBar
          searchPlaceholder="(search not used in reports)"
          filters={[
            { key: "from", label: "From", type: "date" },
            { key: "to", label: "To", type: "date" },
            { key: "type", label: "Area", type: "select", options: [{ value: "TURF", label: "Turf" }, { value: "GAMING", label: "Gaming zone" }] },
            { key: "resourceId", label: "Facility / setup", type: "select", options: [...resources[0], ...resources[1]].map((x) => ({ value: x.id, label: x.name })) },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Bookings" value={s.bookings} sub={`${s.cancelled} cancelled · ${s.noShow} no-show`} />
        {fin && <Stat label="Collected" value={formatBDT(s.collected)} sub={`Refunded ${formatBDT(s.refunded)}`} />}
        {fin && <Stat label="Booked value" value={formatBDT(s.grossBooked)} sub={`Discounts ${formatBDT(s.discounts)}`} />}
        {fin && <Stat label="Outstanding" value={formatBDT(s.outstanding)} tone="warn" sub={`Refunds pending ${formatBDT(s.refundsPending)}`} />}
        <Stat label="Customers" value={s.customers} sub={`${s.repeatCustomers} repeat`} />
      </div>
      <Card className="p-5"><p className="mb-4 font-semibold">{fin ? "Daily revenue" : "Daily bookings"}</p><BarChart data={r.series} valueKey={fin ? "revenue" : "turf"} secondaryKey={fin ? undefined : "gaming"} labelKey="date" money={fin} /></Card>
      <div className="grid gap-4 lg:grid-cols-3">
        {fin && <Card className="p-5"><p className="mb-4 font-semibold">Revenue by facility / setup</p><RankBars money items={r.byResource} /></Card>}
        {fin && <Card className="p-5"><p className="mb-4 font-semibold">Revenue by payment method</p><RankBars money items={r.byMethod} /></Card>}
        <Card className="p-5"><p className="mb-4 font-semibold">Bookings by facility</p><RankBars items={r.bookingsByResource} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Game popularity</p><RankBars items={r.byGame} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Status breakdown (cancellations)</p><RankBars items={r.byStatus} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Booking source</p><RankBars items={r.bySource} /></Card>
        <Card className="p-5">
          <p className="mb-4 font-semibold">Turf utilization</p>
          <ul className="space-y-3 text-sm">{r.utilization.map((u) => <li key={u.name}><div className="mb-1 flex justify-between"><span>{u.name}</span><span className="text-muted">{u.pct}% · {Math.round(u.used / 60)} h</span></div><div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full bg-neon" style={{ width: `${Math.min(100, u.pct)}%` }} /></div></li>)}</ul>
        </Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Staff performance (bookings created)</p><RankBars items={r.staffBookings} /></Card>
        {fin && <Card className="p-5"><p className="mb-4 font-semibold">Payments collected by staff</p><RankBars money items={r.byStaff} /></Card>}
        <Card className="p-5"><p className="mb-4 font-semibold">SMS delivery</p><RankBars items={r.sms} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">CCTV footage requests</p><RankBars items={r.footage} /></Card>
      </div>
      <Card className="p-5"><p className="mb-4 font-semibold">Peak hours (booking start times)</p><HourHeat data={r.peak} /></Card>
    </div>
  );
}
