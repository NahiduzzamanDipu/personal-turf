import Link from "next/link";
import { ArrowRight, Calendar, Car, Clapperboard, Gamepad2, Lock, MessageSquareQuote, ShieldCheck, ShowerHead, Sofa, Star, Trophy, Zap } from "lucide-react";
import { db } from "@/lib/db";
import { getBusiness } from "@/lib/settings";
import { getDict } from "@/lib/i18n";
import { formatBDT } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/time";
import { Badge, LinkButton, SectionHeading } from "@/components/ui";
import { TodayStrip } from "@/components/site/today-strip";
import { VenueMap } from "@/components/site/map";
import { activeOffers, firstImage, getBookableTurfs, mapsEmbedKey, publicFaqs, upcomingEvents } from "@/server/public";
import { localBusinessJsonLd } from "@/server/seo";

export const dynamic = "force-dynamic";

const AMENITY_ICON: Record<string, React.ComponentType<{ className?: string }>> = { gamepad: Gamepad2, sofa: Sofa, car: Car, shower: ShowerHead, lock: Lock, cross: ShieldCheck };

export default async function HomePage() {
  const [b, t, turfs, amenities, setups, events, offers, gallery, reviews, faqs, key, packages] = await Promise.all([
    getBusiness(),
    getDict(),
    getBookableTurfs(),
    db.facility.findMany({ where: { isBookable: false, isActive: true }, orderBy: { sortOrder: "asc" }, take: 6 }),
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { hourlyPrice: "asc" } }),
    upcomingEvents(3),
    activeOffers(),
    db.galleryItem.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 6 }),
    db.review.findMany({ where: { isPublished: true }, orderBy: { createdAt: "desc" }, take: 3 }),
    publicFaqs(),
    mapsEmbedKey(),
    db.package.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 3 }),
  ]);
  const minTurf = Math.min(...turfs.map((x) => x.hourlyPrice), Infinity);
  const minGame = Math.min(...setups.map((x) => x.hourlyPrice), Infinity);
  const heroTurf = turfs[0];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessJsonLd(b, faqs)) }} />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center opacity-60" style={{ backgroundImage: `url(${firstImage(heroTurf?.images) ?? "/media/turf-night.svg"})` }} aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-b from-bg/30 via-bg/70 to-bg" aria-hidden />
        <div className="container-x relative pb-10 pt-14 sm:pb-16 sm:pt-24">
          <Badge tone="neon" className="mb-5"><Zap className="h-3 w-3" /> Live slot availability · Instant SMS confirmation</Badge>
          <h1 className="h-display max-w-3xl text-[40px] leading-[1.05] sm:text-6xl">
            {b["business.name"]}
            <span className="block text-muted">{b["business.tagline"]}</span>
          </h1>
          <p className="mt-5 max-w-xl text-base text-muted sm:text-lg">
            Floodlit FIFA-grade turf, a full gaming zone and match video on request — book in under a minute, pay with bKash or at the venue.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <LinkButton href="/book" size="lg">{t.bookTurf} <ArrowRight className="h-4 w-4" /></LinkButton>
            <LinkButton href="/facilities" size="lg" variant="secondary">{t.exploreFacilities}</LinkButton>
          </div>
          <dl className="mt-10 grid max-w-xl grid-cols-3 gap-4 border-t border-white/10 pt-6">
            <div><dt className="text-xs text-muted">Turf from</dt><dd className="font-display text-xl font-semibold">{Number.isFinite(minTurf) ? formatBDT(minTurf) : "—"}<span className="text-sm text-muted">/hr</span></dd></div>
            <div><dt className="text-xs text-muted">Gaming from</dt><dd className="font-display text-xl font-semibold">{Number.isFinite(minGame) ? formatBDT(minGame) : "—"}<span className="text-sm text-muted">/hr</span></dd></div>
            <div><dt className="text-xs text-muted">Open</dt><dd className="font-display text-xl font-semibold">Till late</dd></div>
          </dl>
        </div>
      </section>

      {/* Today's availability (quick booking) */}
      <section className="container-x py-10">
        <SectionHeading eyebrow="Quick booking" title={t.todaysAvailability} subtitle="Tap any green slot to book it. Updated in real time." action={<LinkButton href="/book" variant="outline" size="sm">See all dates <ArrowRight className="h-4 w-4" /></LinkButton>} />
        <TodayStrip turfs={turfs.map((x) => ({ id: x.id, name: x.name, slug: x.slug }))} />
      </section>

      {/* Featured turfs */}
      <section className="container-x py-10">
        <SectionHeading eyebrow="Play" title="Pitches built for proper football" />
        <div className="grid gap-4 md:grid-cols-3">
          {turfs.map((f, i) => (
            <Link key={f.id} href={`/book?turf=${f.slug}`} className="card group overflow-hidden transition hover:border-neon/40" style={{ animationDelay: `${i * 60}ms` }}>
              <div className="aspect-[16/10] bg-raised bg-cover bg-center transition duration-500 group-hover:scale-[1.02]" style={{ backgroundImage: `url(${firstImage(f.images) ?? "/media/turf-day.svg"})` }} />
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{f.name}</p>
                  <p className="whitespace-nowrap text-sm text-neon">{formatBDT(f.hourlyPrice)}/hr</p>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{f.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {f.dimensions && <Badge>{f.dimensions}</Badge>}
                  {f.sportTypes.split(",").filter(Boolean).map((s) => <Badge key={s}>{s}</Badge>)}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Gaming promo */}
      <section className="container-x py-10">
        <div className="card relative overflow-hidden p-6 sm:p-10">
          <div className="absolute inset-y-0 right-0 hidden w-1/2 bg-cover bg-center opacity-70 md:block" style={{ backgroundImage: "url(/media/gaming.svg)" }} aria-hidden />
          <div className="absolute inset-y-0 right-0 hidden w-1/2 bg-gradient-to-r from-surface to-transparent md:block" aria-hidden />
          <div className="relative max-w-md">
            <Badge tone="neon"><Gamepad2 className="h-3 w-3" /> Gaming Zone</Badge>
            <h2 className="h-display mt-4 text-3xl">Warm down with a controller.</h2>
            <p className="mt-3 text-muted">{setups.length} stations — PS5, direct-drive racing rig, 240 Hz PCs and VR. Book by the half hour.</p>
            <div className="mt-6 flex gap-3">
              <LinkButton href="/gaming">Book gaming</LinkButton>
              <LinkButton href="/gaming#games" variant="secondary">See games</LinkButton>
            </div>
          </div>
        </div>
      </section>

      {/* Offers + pricing preview */}
      <section className="container-x grid gap-4 py-10 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <SectionHeading eyebrow="Offers" title="This week's deals" />
          <div className="grid gap-3">
            {offers.length ? offers.map((o) => (
              <div key={o.id} className="card flex items-start gap-4 p-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-neon/10 text-neon"><Star className="h-5 w-5" /></div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{o.title}</p>{o.badge && <Badge tone="neon">{o.badge}</Badge>}</div>
                  {o.description && <p className="mt-1 text-sm text-muted">{o.description}</p>}
                  {o.couponCode && <p className="mt-2 font-mono text-sm text-neon">{o.couponCode}</p>}
                </div>
              </div>
            )) : <p className="text-sm text-muted">No offers running right now.</p>}
          </div>
        </div>
        <div>
          <SectionHeading eyebrow="Pricing" title="Simple, transparent rates" action={<LinkButton href="/pricing" variant="outline" size="sm">Full pricing</LinkButton>} />
          <div className="grid gap-3 sm:grid-cols-3">
            {packages.map((p) => (
              <div key={p.id} className="card p-4">
                <p className="text-xs font-medium text-muted">{p.type === "BUNDLE" ? "Bundle" : p.type === "GAMING" ? "Gaming" : "Turf"}</p>
                <p className="mt-1 font-semibold">{p.name}</p>
                <p className="mt-3 font-display text-2xl font-semibold">{formatBDT(p.price)}</p>
                <p className="mt-1 text-xs text-muted">{p.hours} hrs · valid {p.validityDays} days</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Events */}
      {events.length > 0 && (
        <section className="container-x py-10">
          <SectionHeading eyebrow="Compete" title="Upcoming events & tournaments" action={<LinkButton href="/events" variant="outline" size="sm">All events</LinkButton>} />
          <div className="grid gap-4 md:grid-cols-3">
            {events.map((e) => (
              <Link href={`/events/${e.slug}`} key={e.id} className="card group overflow-hidden hover:border-neon/40">
                <div className="aspect-[16/9] bg-raised bg-cover bg-center" style={{ backgroundImage: `url(${e.coverUrl ?? "/media/turf-night.svg"})` }} />
                <div className="p-4">
                  <p className="flex items-center gap-1.5 text-xs text-neon"><Calendar className="h-3.5 w-3.5" />{formatDate(e.startsAt)} · {formatTime(e.startsAt)}</p>
                  <p className="mt-1 font-semibold">{e.title}</p>
                  <p className="mt-1 text-sm text-muted">{e.fee ? `Entry ${formatBDT(e.fee)}` : "Free entry"}{e.prizes ? ` · ${e.prizes.split("·")[0]}` : ""}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Facilities */}
      <section className="container-x py-10">
        <SectionHeading eyebrow="Venue" title="Everything around the game" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {amenities.map((a) => {
            const Icon = AMENITY_ICON[a.icon ?? ""] ?? ShieldCheck;
            return (
              <div key={a.id} className="card p-4">
                <Icon className="h-5 w-5 text-neon" />
                <p className="mt-3 font-semibold">{a.name}</p>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{a.description}</p>
              </div>
            );
          })}
          <div className="card p-4">
            <Clapperboard className="h-5 w-5 text-neon" />
            <p className="mt-3 font-semibold">Match footage</p>
            <p className="mt-1 text-sm text-muted">Request the CCTV recording of your match from your booking.</p>
          </div>
        </div>
      </section>

      {/* Gallery */}
      {gallery.length > 0 && (
        <section className="container-x py-10">
          <SectionHeading eyebrow="Gallery" title="Inside the arena" action={<LinkButton href="/gallery" variant="outline" size="sm">Open gallery</LinkButton>} />
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {gallery.map((g, i) => (
              <Link key={g.id} href="/gallery" className={`overflow-hidden rounded-2xl bg-raised ${i === 0 ? "col-span-2 row-span-2 md:col-span-2" : ""}`}>
                <div className="aspect-square h-full w-full bg-cover bg-center transition duration-500 hover:scale-[1.03]" style={{ backgroundImage: `url(${g.thumbUrl ?? g.url})` }} role="img" aria-label={g.alt ?? g.title} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Testimonials */}
      {reviews.length > 0 && (
        <section className="container-x py-10">
          <SectionHeading eyebrow="Players" title="What regulars say" />
          <div className="grid gap-3 md:grid-cols-3">
            {reviews.map((r) => (
              <figure key={r.id} className="card p-5">
                <MessageSquareQuote className="h-5 w-5 text-neon" />
                <blockquote className="mt-3 text-[15px]">{r.text}</blockquote>
                <figcaption className="mt-4 flex items-center justify-between text-sm">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-warn" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-line">{"★".repeat(5 - r.rating)}</span></span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Location + FAQ */}
      <section className="container-x grid gap-8 py-10 lg:grid-cols-2">
        <div>
          <SectionHeading eyebrow="Find us" title="Location" subtitle={b["business.hours"]} />
          <VenueMap lat={b["business.lat"]} lng={b["business.lng"]} address={b["business.address"]} apiKey={key} name={b["business.name"]} />
        </div>
        <div>
          <SectionHeading eyebrow="FAQ" title="Good to know" />
          <div className="divide-y divide-line/70 rounded-2xl border border-line/70 bg-surface">
            {faqs.slice(0, 6).map((f) => (
              <details key={f.id} className="group p-4 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.question}
                  <span className="text-muted transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm text-muted">{f.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="container-x py-10">
        <div className="card turf-lines flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <p className="flex items-center gap-2 text-sm text-neon"><Trophy className="h-4 w-4" /> Ready when you are</p>
            <p className="h-display mt-1 text-2xl">Grab tonight's slot before your rivals do.</p>
          </div>
          <LinkButton href="/book" size="lg">{t.bookTurf}</LinkButton>
        </div>
      </section>
    </>
  );
}
