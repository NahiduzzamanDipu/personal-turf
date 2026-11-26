import type { Metadata } from "next";
import { Gamepad2, Monitor, Users } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { formatBDT } from "@/lib/money";
import { Badge, EmptyState, SectionHeading } from "@/components/ui";
import { BookingFlow } from "@/components/booking/booking-flow";
import { checkoutConfig, firstImage, gamingFlowData, publicFaqs } from "@/server/public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gaming Zone", description: "Book PS5 stations, racing simulators, gaming PCs and VR by the half hour. Live availability.", alternates: { canonical: "/gaming" } };

export default async function GamingPage({ searchParams }: { searchParams: Promise<{ game?: string }> }) {
  const sp = await searchParams;
  const [flow, setups, cfg, user, faqs, packages] = await Promise.all([
    gamingFlowData(),
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { sortOrder: "asc" }, include: { games: { include: { game: true } } } }),
    checkoutConfig(),
    getCurrentUser(),
    publicFaqs("GAMING"),
    db.package.findMany({ where: { isActive: true, type: { in: ["GAMING", "BUNDLE"] } } }),
  ]);
  const initialGame = flow.games.find((g) => g.id === sp.game || g.name.toLowerCase().replace(/\W+/g, "-") === sp.game)?.id ?? null;
  return (
    <>
      <section className="relative overflow-hidden border-b border-line/50">
        <div className="absolute inset-0 bg-cover bg-center opacity-50" style={{ backgroundImage: "url(/media/gaming.svg)" }} aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-b from-bg/40 to-bg" aria-hidden />
        <div className="container-x relative py-12 sm:py-16">
          <Badge tone="neon"><Gamepad2 className="h-3 w-3" /> Gaming Zone</Badge>
          <h1 className="h-display mt-4 max-w-2xl text-4xl sm:text-5xl">Consoles, rigs and VR — booked in seconds.</h1>
          <p className="mt-4 max-w-xl text-muted">{setups.length} stations, {flow.games.length} titles. Pick your game, pick your setup, play.</p>
        </div>
      </section>

      <section className="container-x py-8">
        <SectionHeading eyebrow="Book" title="Book a session" />
        {flow.games.length && flow.resources.length ? (
          <BookingFlow type="GAMING" resources={flow.resources} games={flow.games} categories={flow.categories} initialGameId={initialGame} methods={cfg.methods} instructions={cfg.instructions} me={user && !user.isStaff ? { name: user.name, phone: user.phone, email: user.email } : null} />
        ) : (
          <EmptyState icon={<Gamepad2 className="h-5 w-5" />} title="Gaming bookings open soon" body="Our team is setting up the stations. Check back shortly." />
        )}
      </section>

      <section id="games" className="container-x py-8">
        <SectionHeading eyebrow="Setups" title="Stations & rates" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {setups.map((s) => (
            <div key={s.id} className="card overflow-hidden">
              <div className="aspect-[16/9] bg-raised bg-cover bg-center" style={{ backgroundImage: `url(${firstImage(s.images) ?? "/media/gaming.svg"})` }} />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{s.name}</p>
                  {s.status === "MAINTENANCE" ? <Badge tone="orange">Maintenance</Badge> : <span className="text-sm text-neon">{formatBDT(s.hourlyPrice)}/hr</span>}
                </div>
                <p className="mt-2 flex items-center gap-2 text-sm text-muted"><Monitor className="h-4 w-4" />{s.display}</p>
                <p className="mt-1 flex items-center gap-2 text-sm text-muted"><Users className="h-4 w-4" />{s.controllers} controller{s.controllers > 1 ? "s" : ""}</p>
                {s.accessories && <p className="mt-1 text-xs text-muted">{s.accessories}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">{s.games.map((g) => <Badge key={g.gameId}>{g.game.name}</Badge>)}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {packages.length > 0 && (
        <section className="container-x py-8">
          <SectionHeading eyebrow="Packages" title="Play more, pay less" />
          <div className="grid gap-3 sm:grid-cols-3">
            {packages.map((p) => (
              <div key={p.id} className="card p-4">
                <p className="font-semibold">{p.name}</p>
                <p className="mt-1 text-sm text-muted">{p.description}</p>
                <p className="mt-3 font-display text-2xl font-semibold">{formatBDT(p.price)}</p>
                <p className="text-xs text-muted">Ask at the counter · valid {p.validityDays} days</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {faqs.length > 0 && (
        <section className="container-x py-8">
          <SectionHeading eyebrow="FAQ" title="Before you play" />
          <div className="divide-y divide-line/70 rounded-2xl border border-line/70 bg-surface">
            {faqs.map((f) => (
              <details key={f.id} className="p-4"><summary className="cursor-pointer font-medium">{f.question}</summary><p className="mt-2 text-sm text-muted">{f.answer}</p></details>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
