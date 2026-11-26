import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarCheck, Camera, Gamepad2, MessageSquare, Plug, Plus, Wallet } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { dashboardStats, dailySeries, defaultRange, reportData } from "@/server/admin/stats";
import { Badge, Card, LinkButton, PageHeader, Stat, cn } from "@/components/ui";
import { BarChart, HourHeat, RankBars } from "@/components/admin/charts";
import { formatBDT } from "@/lib/money";
import { formatDate, formatRange, formatTime, todayLocal } from "@/lib/time";
import { STATUS_LABEL, statusTone, type BookingStatus } from "@/server/bookings/status";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await pageGuard("dashboard.view");
  const fin = can(user, "reports.financial") || can(user, "payments.view");
  const range = defaultRange(14);
  const [s, series, rep] = await Promise.all([dashboardStats(), dailySeries(range), reportData(defaultRange(30))]);
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good ${new Date().getUTCHours() + 6 < 12 ? "morning" : new Date().getUTCHours() + 6 < 18 ? "afternoon" : "evening"}, ${user.name.split(" ")[0]}`}
        subtitle={formatDate(todayLocal())}
        actions={can(user, "bookings.create") && <LinkButton href="/admin/bookings/new"><Plus className="h-4 w-4" /> New booking</LinkButton>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Today's bookings" value={s.today.bookings} sub={`${s.today.turf} turf · ${s.today.gaming} gaming`} icon={<CalendarCheck className="h-4 w-4" />} />
        {fin && <Stat label="Today's revenue" value={formatBDT(s.today.revenue)} sub={`Week ${formatBDT(s.revenueWeek)} · Month ${formatBDT(s.revenueMonth)}`} icon={<Wallet className="h-4 w-4" />} />}
        <Stat label="Pending payments" value={s.pendingPayments.count} sub={`${formatBDT(s.pendingPayments.amount)} due · ${s.pendingVerify} to verify`} icon={<AlertTriangle className="h-4 w-4" />} tone="warn" />
        <Stat label="Footage requests" value={s.footage} sub="Awaiting review or export" icon={<Camera className="h-4 w-4" />} tone="info" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <p className="font-semibold">{fin ? "Revenue — last 14 days" : "Bookings — last 14 days"}</p>
            <Link href="/admin/reports" className="text-sm text-muted hover:text-ink">Reports</Link>
          </div>
          <BarChart data={series} valueKey={fin ? "revenue" : "turf"} secondaryKey={fin ? undefined : "gaming"} labelKey="date" money={fin} />
        </Card>
        <Card className="p-5">
          <p className="mb-4 font-semibold">Live floor</p>
          <p className="mb-2 text-xs text-muted">Turfs</p>
          <div className="mb-4 grid grid-cols-2 gap-2">
            {s.turfs.map((t) => (
              <div key={t.id} className={cn("rounded-xl border p-3 text-sm", t.occupied ? "border-bad/30 bg-bad/[0.06]" : "border-ok/30 bg-ok/[0.06]")}>
                <p className="truncate font-medium">{t.name}</p>
                <p className={cn("text-xs", t.occupied ? "text-bad" : "text-ok")}>{t.occupied ? "In play" : "Free now"}</p>
              </div>
            ))}
          </div>
          <p className="mb-2 text-xs text-muted">Gaming setups</p>
          <div className="flex flex-wrap gap-1.5">
            {s.setups.map((g) => <Badge key={g.id} tone={g.status === "MAINTENANCE" ? "orange" : g.inUse ? "red" : "green"}><Gamepad2 className="h-3 w-3" />{g.name}</Badge>)}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-semibold">Next 6 hours</p>
            <Link href="/admin/calendar" className="flex items-center gap-1 text-sm text-muted hover:text-ink">Calendar <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          {s.upcoming.length ? (
            <ul className="divide-y divide-line/60">
              {s.upcoming.map((b) => (
                <li key={b.id}>
                  <Link href={`/admin/bookings/${b.id}`} className="flex items-center gap-3 py-3 hover:bg-white/[0.02]">
                    <span className="w-20 shrink-0 text-sm font-semibold tabular-nums">{formatTime(b.startsAt)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{b.customer.name} · {b.resourceName}{b.gameName ? ` · ${b.gameName}` : ""}</p>
                      <p className="text-xs text-muted">{formatRange(b.startsAt, b.endsAt)} · {b.code}</p>
                    </div>
                    <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status as BookingStatus]}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted">Nothing scheduled in the next 6 hours.</p>}
        </Card>
        <Card className="p-5">
          <p className="mb-3 font-semibold">System</p>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center justify-between"><span className="flex items-center gap-2 text-muted"><MessageSquare className="h-4 w-4" /> SMS (7 days)</span><span>{s.sms.sent} sent{s.sms.failed ? <span className="text-bad"> · {s.sms.failed} failed</span> : null}</span></li>
            {s.integrations.filter((i) => i.isEnabled || i.status !== "UNCONFIGURED").map((i) => (
              <li key={i.key} className="flex items-center justify-between"><span className="flex items-center gap-2 text-muted"><Plug className="h-4 w-4" /> {i.name}</span><Badge tone={i.status === "OK" ? "green" : i.status === "DEGRADED" ? "orange" : i.status === "DOWN" ? "red" : "gray"}>{i.isEnabled ? i.status.toLowerCase() : "disabled"}</Badge></li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5"><p className="mb-4 font-semibold">Most booked (30 days)</p><RankBars items={rep.bookingsByResource} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Most popular games</p><RankBars items={rep.byGame} /></Card>
        <Card className="p-5"><p className="mb-4 font-semibold">Popular start times</p><HourHeat data={rep.peak.filter((p) => p.hour >= 6 || p.hour < 3)} /></Card>
      </div>
    </div>
  );
}
