import type { Metadata } from "next";
import Link from "next/link";
import { Calendar, Trophy, Users } from "lucide-react";
import { db } from "@/lib/db";
import { formatBDT } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/time";
import { Badge, EmptyState, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Events & tournaments", alternates: { canonical: "/events" } };

export default async function EventsPage() {
  const events = await db.event.findMany({ where: { status: { not: "DRAFT" }, endsAt: { gt: new Date(Date.now() - 30 * 86400_000) } }, orderBy: { startsAt: "asc" }, include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } } });
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="Events" title="Tournaments & events" subtitle="Football cups, gaming brackets and community nights." />
      {!events.length && <EmptyState icon={<Trophy className="h-5 w-5" />} title="No events scheduled" body="Follow us on social media to hear about the next tournament first." />}
      <div className="grid gap-4 md:grid-cols-2">
        {events.map((e) => {
          const past = e.endsAt < new Date();
          return (
            <Link key={e.id} href={`/events/${e.slug}`} className="card group grid overflow-hidden hover:border-neon/40 sm:grid-cols-[180px_1fr]">
              <div className="aspect-[16/9] bg-raised bg-cover bg-center sm:aspect-auto" style={{ backgroundImage: `url(${e.coverUrl ?? "/media/turf-night.svg"})` }} />
              <div className="p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={past ? "gray" : e.status === "OPEN" ? "neon" : "orange"}>{past ? "Finished" : e.status === "OPEN" ? "Registration open" : e.status.toLowerCase()}</Badge>
                  <Badge>{e.type.replace(/_/g, " ").toLowerCase()}</Badge>
                </div>
                <p className="mt-2 text-lg font-semibold">{e.title}</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><Calendar className="h-4 w-4" />{formatDate(e.startsAt)} · {formatTime(e.startsAt)}</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><Users className="h-4 w-4" />{e._count.registrations}{e.participantLimit ? ` / ${e.participantLimit}` : ""} registered · {e.fee ? formatBDT(e.fee) : "Free"}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
