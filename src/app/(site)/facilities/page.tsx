import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Car, Gamepad2, Lock, ShieldCheck, ShowerHead, Sofa } from "lucide-react";
import { db } from "@/lib/db";
import { formatBDT } from "@/lib/money";
import { formatMinute } from "@/lib/time";
import { Badge, EmptyState, LinkButton, SectionHeading } from "@/components/ui";
import { firstImage } from "@/server/public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Facilities", description: "Turfs, courts, gaming zone, lounge, parking, showers and lockers.", alternates: { canonical: "/facilities" } };
const ICON: Record<string, React.ComponentType<{ className?: string }>> = { gamepad: Gamepad2, sofa: Sofa, car: Car, shower: ShowerHead, lock: Lock, cross: ShieldCheck };

export default async function FacilitiesPage() {
  const all = await db.facility.findMany({ where: { isActive: true }, orderBy: [{ isBookable: "desc" }, { sortOrder: "asc" }] });
  const bookable = all.filter((f) => f.isBookable);
  const amenities = all.filter((f) => !f.isBookable);
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="Facilities" title="Built for players, run like a club" subtitle="Every pitch and amenity below is maintained daily. Tap a turf to see live availability." />
      {!all.length && <EmptyState icon={<Building2 className="h-5 w-5" />} title="Facilities coming soon" />}
      <div className="grid gap-5">
        {bookable.map((f) => (
          <article key={f.id} className="card grid overflow-hidden md:grid-cols-[1.1fr_1fr]">
            <div className="aspect-[16/10] bg-raised bg-cover bg-center md:aspect-auto" style={{ backgroundImage: `url(${firstImage(f.images) ?? "/media/turf-day.svg"})` }} role="img" aria-label={f.name} />
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="h-display text-xl">{f.name}</h2>
                <Badge tone="neon">{f.indoor ? "Indoor" : "Outdoor"}</Badge>
              </div>
              <p className="mt-2 text-muted">{f.description}</p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {f.dimensions && <Spec k="Dimensions" v={f.dimensions} />}
                {f.surface && <Spec k="Surface" v={f.surface} />}
                {f.capacity && <Spec k="Players" v={`Up to ${f.capacity}`} />}
                <Spec k="Hours" v={`${formatMinute(f.openMinute)} – ${formatMinute(f.closeMinute)}`} />
                <Spec k="Slot length" v={`${f.slotMinutes} min`} />
                <Spec k="From" v={`${formatBDT(f.hourlyPrice)}/hr`} />
              </dl>
              <div className="mt-4 flex flex-wrap gap-1.5">{f.sportTypes.split(",").filter(Boolean).map((s) => <Badge key={s}>{s}</Badge>)}</div>
              <LinkButton href={`/book?turf=${f.slug}`} className="mt-5">Check availability</LinkButton>
            </div>
          </article>
        ))}
      </div>
      {amenities.length > 0 && (
        <>
          <h2 className="h-display mb-4 mt-12 text-2xl">Amenities</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {amenities.map((a) => {
              const Icon = ICON[a.icon ?? ""] ?? Building2;
              const content = (
                <>
                  <Icon className="h-5 w-5 text-neon" />
                  <p className="mt-3 font-semibold">{a.name}</p>
                  <p className="mt-1 text-sm text-muted">{a.description}</p>
                </>
              );
              return a.kind === "GAMING_ZONE" ? <Link key={a.id} href="/gaming" className="card p-5 hover:border-neon/40">{content}</Link> : <div key={a.id} className="card p-5">{content}</div>;
            })}
          </div>
        </>
      )}
    </div>
  );
}

function Spec({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl bg-raised/60 p-3">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="mt-0.5 font-medium">{v}</dd>
    </div>
  );
}
