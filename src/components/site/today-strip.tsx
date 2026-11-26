import Link from "next/link";
import { getAvailability } from "@/server/bookings/engine";
import { todayLocal } from "@/lib/time";
import { formatBDT } from "@/lib/money";
import { cn } from "@/components/ui";

/** Server-rendered "today's availability" preview for each turf. */
export async function TodayStrip({ turfs }: { turfs: { id: string; name: string; slug: string }[] }) {
  const date = todayLocal();
  const rows = await Promise.all(turfs.map(async (t) => ({ t, a: await getAvailability("TURF", t.id, date).catch(() => null) })));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {rows.map(({ t, a }) => {
        const upcoming = a?.slots.filter((s) => s.status !== "UNAVAILABLE") ?? [];
        const free = upcoming.filter((s) => s.status === "AVAILABLE");
        return (
          <div key={t.id} className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-semibold">{t.name}</p>
              <span className={cn("text-xs font-medium", free.length ? "text-ok" : "text-bad")}>{free.length ? `${free.length} slots left today` : "Fully booked today"}</span>
            </div>
            <div className="scroll-x">
              {upcoming.slice(0, 12).map((s) => (
                <Link key={s.startsAt} href={`/book?turf=${t.slug}`} className={cn("focus-ring flex h-14 w-[84px] shrink-0 flex-col justify-center rounded-xl border px-2.5 text-xs", s.status === "AVAILABLE" ? "border-ok/30 bg-ok/[0.06]" : s.status === "PENDING" ? "border-warn/30 bg-warn/[0.06] text-warn" : s.status === "MAINTENANCE" ? "border-line text-muted" : "border-bad/25 bg-bad/[0.06] text-bad/80")}>
                  <span className="font-semibold tabular-nums">{s.label}</span>
                  <span className="opacity-80">{s.status === "AVAILABLE" ? formatBDT(s.price) : s.status === "PENDING" ? "Reserved" : s.status === "MAINTENANCE" ? "Closed" : "Booked"}</span>
                </Link>
              ))}
              {!upcoming.length && <p className="text-sm text-muted">No more slots today — check tomorrow.</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
