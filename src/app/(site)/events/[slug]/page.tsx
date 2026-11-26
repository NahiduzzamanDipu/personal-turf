import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Award, Calendar, Clock, ScrollText, Users } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { formatBDT } from "@/lib/money";
import { formatDate, formatDateTime, formatTime } from "@/lib/time";
import { Badge } from "@/components/ui";
import { EventRegisterForm } from "@/components/site/forms";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const e = await db.event.findUnique({ where: { slug: (await params).slug } });
  return e ? { title: e.title, description: e.description ?? undefined, openGraph: { images: e.coverUrl ? [e.coverUrl] : undefined } } : {};
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [e, user] = await Promise.all([
    db.event.findUnique({ where: { slug }, include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } } }),
    getCurrentUser(),
  ]);
  if (!e || e.status === "DRAFT") notFound();
  const full = e.participantLimit != null && e._count.registrations >= e.participantLimit;
  const closed = !e.registrationOpen || e.status !== "OPEN" || (e.registrationDeadline && e.registrationDeadline < new Date()) || full;
  return (
    <div>
      <div className="relative h-56 bg-raised bg-cover bg-center sm:h-72" style={{ backgroundImage: `url(${e.coverUrl ?? "/media/turf-night.svg"})` }}>
        <div className="absolute inset-0 bg-gradient-to-t from-bg to-transparent" />
      </div>
      <div className="container-x -mt-16 grid gap-6 pb-10 lg:grid-cols-[1fr_360px]">
        <div className="relative">
          <Badge tone="neon">{e.type.replace(/_/g, " ").toLowerCase()}</Badge>
          <h1 className="h-display mt-3 text-3xl sm:text-4xl">{e.title}</h1>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <Info icon={<Calendar className="h-4 w-4" />} k="Date" v={formatDate(e.startsAt)} />
            <Info icon={<Clock className="h-4 w-4" />} k="Time" v={`${formatTime(e.startsAt)} – ${formatTime(e.endsAt)}`} />
            <Info icon={<Users className="h-4 w-4" />} k="Spots" v={`${e._count.registrations}${e.participantLimit ? ` / ${e.participantLimit}` : ""}`} />
            <Info icon={<Award className="h-4 w-4" />} k="Entry" v={e.fee ? formatBDT(e.fee) : "Free"} />
          </div>
          {e.description && <p className="mt-6 whitespace-pre-line text-[15px] leading-relaxed text-muted">{e.description}</p>}
          {e.prizes && (<><h2 className="mt-8 flex items-center gap-2 font-semibold"><Award className="h-4 w-4 text-neon" /> Prizes</h2><p className="mt-2 text-muted">{e.prizes}</p></>)}
          {e.rules && (<><h2 className="mt-8 flex items-center gap-2 font-semibold"><ScrollText className="h-4 w-4 text-neon" /> Rules</h2><p className="mt-2 whitespace-pre-line text-muted">{e.rules}</p></>)}
        </div>
        <aside className="relative lg:pt-10">
          {closed ? (
            <div className="card p-5 text-sm text-muted">{full ? "This event is full." : "Registration is closed."}</div>
          ) : (
            <>
              <EventRegisterForm eventId={e.id} teamBased={e.teamBased} me={user && !user.isStaff ? { name: user.name, phone: user.phone } : null} />
              {e.registrationDeadline && <p className="mt-2 text-xs text-muted">Registration closes {formatDateTime(e.registrationDeadline)}</p>}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Info({ icon, k, v }: { icon: React.ReactNode; k: string; v: string }) {
  return (
    <div className="card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted">{icon}{k}</p>
      <p className="mt-1 font-medium">{v}</p>
    </div>
  );
}
