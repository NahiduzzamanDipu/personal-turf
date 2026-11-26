import type { Metadata } from "next";
import { db } from "@/lib/db";
import { formatBDT } from "@/lib/money";
import { formatDate, formatMinute } from "@/lib/time";
import { Badge, LinkButton, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pricing", description: "Hourly, peak, off-peak, weekend and holiday turf rates, gaming rates and packages.", alternates: { canonical: "/pricing" } };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const days = (s: string) => {
  const d = s.split(",").filter(Boolean).map(Number);
  return d.length === 7 ? "Every day" : d.map((x) => DAYS[x]).join(", ");
};

export default async function PricingPage() {
  const [turfs, setups, rules, packages, holidays, games] = await Promise.all([
    db.facility.findMany({ where: { isBookable: true, isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { sortOrder: "asc" } }),
    db.priceRule.findMany({ where: { isActive: true }, orderBy: [{ resourceType: "asc" }, { priority: "desc" }] }),
    db.package.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.specialDate.findMany({ where: { type: "HOLIDAY", date: { gte: new Date().toISOString().slice(0, 10) } }, orderBy: { date: "asc" }, take: 6 }),
    db.game.findMany({ where: { isActive: true, hourlyRate: { not: null } } }),
  ]);
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="Pricing" title="Rates & packages" subtitle="Prices are per hour and calculated automatically per slot when you book. The checkout always shows the exact total." />
      <h2 className="h-display mb-3 text-xl">Turf</h2>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {turfs.map((t) => {
          const r = rules.filter((x) => x.resourceType === "TURF" && (!x.resourceId || x.resourceId === t.id));
          return (
            <div key={t.id} className="card p-5">
              <p className="font-semibold">{t.name}</p>
              <p className="mt-2 font-display text-3xl font-semibold">{formatBDT(t.hourlyPrice)}<span className="text-base text-muted">/hr</span></p>
              <p className="text-xs text-muted">Standard rate · {t.slotMinutes}-min slots · {t.depositPercent}% advance</p>
              <ul className="mt-4 space-y-2 text-sm">
                {r.map((x) => (
                  <li key={x.id} className="flex items-start justify-between gap-3">
                    <span><Badge tone={x.label === "PEAK" ? "orange" : x.label === "OFF_PEAK" ? "green" : "blue"}>{x.label.replace("_", "-").toLowerCase()}</Badge> <span className="ml-1 text-muted">{days(x.daysOfWeek)} · {formatMinute(x.startMinute)}–{formatMinute(x.endMinute)}</span></span>
                    <span className="whitespace-nowrap font-medium">{formatBDT(x.pricePerHour)}</span>
                  </li>
                ))}
              </ul>
              <LinkButton href={`/book?turf=${t.slug}`} variant="outline" size="sm" className="mt-5 w-full">Book {t.name}</LinkButton>
            </div>
          );
        })}
      </div>

      <h2 className="h-display mb-3 mt-12 text-xl">Gaming</h2>
      <div className="card divide-y divide-line/60">
        {setups.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 p-4">
            <div><p className="font-medium">{s.name}</p><p className="text-xs text-muted">{s.display} · min {s.minSlots * s.slotMinutes} min</p></div>
            <p className="font-semibold">{formatBDT(s.hourlyPrice)}/hr</p>
          </div>
        ))}
        {games.map((g) => (
          <div key={g.id} className="flex items-center justify-between gap-3 p-4">
            <div><p className="font-medium">{g.name}</p><p className="text-xs text-muted">Title-specific rate</p></div>
            <p className="font-semibold">{formatBDT(g.hourlyRate!)}/hr</p>
          </div>
        ))}
      </div>

      {packages.length > 0 && (
        <>
          <h2 className="h-display mb-3 mt-12 text-xl">Packages</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {packages.map((p) => (
              <div key={p.id} className="card p-5">
                <Badge tone="neon">{p.type.toLowerCase()}</Badge>
                <p className="mt-3 font-semibold">{p.name}</p>
                <p className="mt-1 text-sm text-muted">{p.description}</p>
                <p className="mt-4 font-display text-2xl font-semibold">{formatBDT(p.price)}</p>
                <p className="text-xs text-muted">{p.hours} hours · valid {p.validityDays} days · buy at the front desk</p>
              </div>
            ))}
          </div>
        </>
      )}
      {holidays.length > 0 && (
        <p className="mt-8 text-sm text-muted">Holiday pricing applies on: {holidays.map((h) => `${h.name} (${formatDate(h.date)})`).join(", ")}.</p>
      )}
    </div>
  );
}
