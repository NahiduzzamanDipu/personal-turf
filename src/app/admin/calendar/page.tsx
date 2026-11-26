import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { pageGuard } from "@/server/admin/guard";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, dayNumber, dayOfWeek, formatDate, formatMinute, formatTime, isValidLocalDate, localToUtc, monthShort, todayLocal, utcToLocal, weekdayShort } from "@/lib/time";
import { STATUS_LABEL, type BookingStatus } from "@/server/bookings/status";
import { LinkButton, PageHeader, buttonClass, cn } from "@/components/ui";

export const metadata = { title: "Booking calendar" };

const TONE: Record<string, string> = {
  PENDING: "border-warn/50 bg-warn/15 text-warn", AWAITING_PAYMENT: "border-warn/50 bg-warn/15 text-warn",
  CONFIRMED: "border-ok/50 bg-ok/15 text-ok", RESERVED: "border-ok/50 bg-ok/15 text-ok",
  CHECKED_IN: "border-info/50 bg-info/15 text-info", IN_PROGRESS: "border-info/50 bg-info/15 text-info",
  COMPLETED: "border-neon/40 bg-neon/10 text-neon", NO_SHOW: "border-bad/40 bg-bad/10 text-bad",
};

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ date?: string; view?: string; type?: string }> }) {
  const user = await pageGuard("bookings.view", "gaming.view");
  const sp = await searchParams;
  const date = sp.date && isValidLocalDate(sp.date) ? sp.date : todayLocal();
  const view = sp.view === "week" || sp.view === "month" ? sp.view : "day";
  const showTurf = can(user, "bookings.view") && sp.type !== "GAMING";
  const showGaming = (can(user, "gaming.view") || can(user, "bookings.view")) && sp.type !== "TURF";

  const [turfs, setups] = await Promise.all([
    showTurf ? db.facility.findMany({ where: { isBookable: true, isActive: true }, orderBy: { sortOrder: "asc" } }) : [],
    showGaming ? db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { sortOrder: "asc" } }) : [],
  ]);
  const resources = [...turfs.map((t) => ({ id: t.id, name: t.name, type: "TURF" })), ...setups.map((s) => ({ id: s.id, name: s.name, type: "GAMING" }))];

  let from = date;
  let to = date;
  if (view === "week") {
    from = addDays(date, -dayOfWeek(date));
    to = addDays(from, 6);
  } else if (view === "month") {
    from = `${date.slice(0, 8)}01`;
    to = addDays(`${addDays(from, 32).slice(0, 8)}01`, -1);
  }
  const bookings = await db.booking.findMany({
    where: { resourceId: { in: resources.map((r) => r.id) }, startsAt: { gte: localToUtc(from, 0), lt: localToUtc(addDays(to, 1), 360) }, status: { notIn: ["CANCELLED", "REJECTED"] } },
    orderBy: { startsAt: "asc" },
    include: { customer: { select: { name: true } } },
  });

  const step = view === "day" ? 1 : view === "week" ? 7 : 30;
  const nav = (d: string) => `?${new URLSearchParams({ date: d, view, ...(sp.type ? { type: sp.type } : {}) })}`;
  const prev = view === "month" ? `${addDays(from, -1).slice(0, 8)}01` : addDays(date, -step);
  const next = view === "month" ? addDays(to, 1) : addDays(date, step);

  // Day timeline spans 6 AM → 3 AM next day.
  const START = 360;
  const END = 1620;
  const pct = (m: number) => ((m - START) / (END - START)) * 100;

  return (
    <div>
      <PageHeader title="Booking calendar" subtitle={view === "day" ? formatDate(date) : `${formatDate(from)} – ${formatDate(to)}`} actions={can(user, "bookings.create") && <LinkButton href="/admin/bookings/new"><Plus className="h-4 w-4" /> New booking</LinkButton>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-line p-1">
          {(["day", "week", "month"] as const).map((v) => <Link key={v} href={`?${new URLSearchParams({ date, view: v, ...(sp.type ? { type: sp.type } : {}) })}`} className={cn("rounded-lg px-3 py-1.5 text-sm capitalize", view === v ? "bg-neon text-neon-ink" : "text-muted")}>{v}</Link>)}
        </div>
        <div className="flex items-center gap-1">
          <Link href={nav(prev)} className={buttonClass("secondary", "sm")} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Link>
          <Link href={nav(todayLocal())} className={buttonClass("secondary", "sm")}>Today</Link>
          <Link href={nav(next)} className={buttonClass("secondary", "sm")} aria-label="Next"><ChevronRight className="h-4 w-4" /></Link>
        </div>
        <div className="flex rounded-xl border border-line p-1 text-sm">
          {[["", "All"], ["TURF", "Turf"], ["GAMING", "Gaming"]].map(([k, l]) => <Link key={k} href={`?${new URLSearchParams({ date, view, ...(k ? { type: k } : {}) })}`} className={cn("rounded-lg px-3 py-1.5", (sp.type ?? "") === k ? "bg-raised text-ink" : "text-muted")}>{l}</Link>)}
        </div>
      </div>

      {view === "day" && (
        <div className="card overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="relative ml-40 h-8 border-b border-line/60">
              {Array.from({ length: (END - START) / 60 + 1 }, (_, i) => START + i * 60).map((m) => (
                <span key={m} className="absolute top-2 -translate-x-1/2 text-[10px] text-muted" style={{ left: `${pct(m)}%` }}>{formatMinute(m).replace(":00", "")}</span>
              ))}
            </div>
            {resources.map((r) => {
              const rows = bookings.filter((b) => b.resourceId === r.id);
              return (
                <div key={r.id} className="flex border-b border-line/40 last:border-0">
                  <div className="w-40 shrink-0 border-r border-line/40 px-3 py-3 text-sm font-medium">{r.name}<p className="text-[11px] font-normal text-muted">{r.type === "TURF" ? "Turf" : "Gaming"}</p></div>
                  <div className="relative h-16 flex-1">
                    {Array.from({ length: (END - START) / 60 }, (_, i) => <span key={i} className="absolute inset-y-0 border-l border-line/30" style={{ left: `${pct(START + i * 60)}%` }} />)}
                    {rows.map((b) => {
                      const s = utcToLocal(b.startsAt);
                      const sMin = s.minute + (s.date > date ? 1440 : 0);
                      const left = Math.max(0, pct(sMin));
                      const width = Math.min(100 - left, (b.durationMinutes / (END - START)) * 100);
                      if (s.date !== date && sMin > END) return null;
                      return (
                        <Link key={b.id} href={`/admin/bookings/${b.id}`} title={`${b.code} · ${b.customer.name} · ${STATUS_LABEL[b.status as BookingStatus]}`} className={cn("absolute inset-y-2 overflow-hidden rounded-lg border px-2 py-1 text-[11px] leading-tight hover:brightness-125", TONE[b.status] ?? "border-line bg-raised text-muted")} style={{ left: `${left}%`, width: `${width}%` }}>
                          <span className="block truncate font-semibold">{b.customer.name}</span>
                          <span className="block truncate opacity-80">{formatTime(b.startsAt)}{b.gameName ? ` · ${b.gameName}` : ""}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "week" && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] table-fixed text-sm">
            <thead><tr className="border-b border-line/60"><th className="w-40 px-3 py-2 text-left text-xs font-medium text-muted">Resource</th>{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => <th key={d} className={cn("px-2 py-2 text-left text-xs font-medium", d === todayLocal() ? "text-neon" : "text-muted")}><Link href={`?date=${d}&view=day`}>{weekdayShort(d)} {dayNumber(d)}</Link></th>)}</tr></thead>
            <tbody>
              {resources.map((r) => (
                <tr key={r.id} className="border-b border-line/40 align-top last:border-0">
                  <td className="px-3 py-2 font-medium">{r.name}</td>
                  {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
                    const list = bookings.filter((b) => b.resourceId === r.id && b.localDate === d);
                    return (
                      <td key={d} className="px-1.5 py-1.5">
                        <div className="space-y-1">
                          {list.slice(0, 4).map((b) => <Link key={b.id} href={`/admin/bookings/${b.id}`} className={cn("block truncate rounded-md border px-1.5 py-0.5 text-[11px]", TONE[b.status] ?? "border-line text-muted")}>{formatTime(b.startsAt)} {b.customer.name}</Link>)}
                          {list.length > 4 && <Link href={`?date=${d}&view=day`} className="block text-[11px] text-muted">+{list.length - 4} more</Link>}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === "month" && (
        <div className="card p-3">
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="py-1">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: dayOfWeek(from) }).map((_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: Number(to.slice(8)) }, (_, i) => addDays(from, i)).map((d) => {
              const list = bookings.filter((b) => b.localDate === d);
              const revenue = list.reduce((s, b) => s + b.total, 0);
              return (
                <Link key={d} href={`?date=${d}&view=day`} className={cn("min-h-[72px] rounded-xl border p-2 text-left transition hover:border-neon/50", d === todayLocal() ? "border-neon/60" : "border-line/60")}>
                  <span className="text-xs font-semibold">{dayNumber(d)}</span>
                  {list.length > 0 && <p className="mt-1 text-[11px] text-neon">{list.length} booking{list.length > 1 ? "s" : ""}</p>}
                  {list.length > 0 && can(user, "payments.view") && <p className="hidden text-[10px] text-muted sm:block">৳{revenue.toLocaleString("en-IN")}</p>}
                </Link>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">{monthShort(from)} {from.slice(0, 4)}</p>
        </div>
      )}
    </div>
  );
}
