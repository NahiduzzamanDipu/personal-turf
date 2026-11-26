import type { Metadata } from "next";
import { Flag, HeartHandshake, Target } from "lucide-react";
import { db } from "@/lib/db";
import { getBusiness } from "@/lib/settings";
import { LinkButton, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "About us", alternates: { canonical: "/about" } };

export default async function AboutPage() {
  const [b, turfs, gallery, setups] = await Promise.all([
    getBusiness(),
    db.facility.findMany({ where: { isBookable: true, isActive: true } }),
    db.galleryItem.findMany({ where: { isActive: true }, take: 4, orderBy: { sortOrder: "asc" } }),
    db.gamingSetup.count({ where: { status: { not: "INACTIVE" } } }),
  ]);
  const sports = [...new Set(turfs.flatMap((t) => t.sportTypes.split(",").filter(Boolean)))];
  return (
    <div className="container-x py-10">
      <SectionHeading eyebrow="About" title={b["business.name"]} subtitle={b["business.tagline"]} />
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="space-y-4 text-[15px] leading-relaxed text-muted">
          <p>We built {b["business.name"]} because good football in the city deserved better than cracked concrete and phone-call bookings. Every pitch uses shock-absorbing underlay, every slot is bookable online, and every match can be replayed from our CCTV.</p>
          <p>Next to the pitches, the gaming zone gives teams somewhere to settle the rematch — on PS5, a direct-drive racing rig or in VR.</p>
          <div className="grid grid-cols-3 gap-3 pt-2">
            <Fact n={turfs.length} label="Bookable pitches" />
            <Fact n={setups} label="Gaming stations" />
            <Fact n={sports.length} label="Sports" />
          </div>
          <p className="pt-2 text-sm">Sports: {sports.join(" · ") || "Football"}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {gallery.map((g) => <div key={g.id} className="aspect-square rounded-2xl bg-raised bg-cover bg-center" style={{ backgroundImage: `url(${g.thumbUrl ?? g.url})` }} role="img" aria-label={g.alt ?? g.title} />)}
        </div>
      </div>
      <div className="mt-12 grid gap-3 md:grid-cols-3">
        <Pillar icon={<Target className="h-5 w-5" />} title="Mission" body="Make it effortless to play — real-time booking, fair pricing and a pitch that's ready when you arrive." />
        <Pillar icon={<Flag className="h-5 w-5" />} title="Vision" body="Become Dhaka's home ground for grassroots football and competitive gaming." />
        <Pillar icon={<HeartHandshake className="h-5 w-5" />} title="Team" body="Groundskeepers, front-desk staff and gaming hosts on every shift, plus first-aid trained supervisors." />
      </div>
      <div className="mt-10 flex gap-3">
        <LinkButton href="/book">Book a turf</LinkButton>
        <LinkButton href="/contact" variant="secondary">Visit us</LinkButton>
      </div>
    </div>
  );
}

function Fact({ n, label }: { n: number; label: string }) {
  return (
    <div className="card p-4">
      <p className="font-display text-3xl font-semibold text-ink">{n}</p>
      <p className="text-xs">{label}</p>
    </div>
  );
}
function Pillar({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="card p-5">
      <span className="text-neon">{icon}</span>
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted">{body}</p>
    </div>
  );
}
