"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, Clock, Gamepad2, MapPin, Tag, Timer } from "lucide-react";
import { Button, Card, Field, Input, Textarea, cn } from "@/components/ui";
import { Sheet, useToast } from "@/components/ui/client";
import { api, ApiClientError, errorMessage } from "@/lib/client";
import { formatBDT } from "@/lib/money";
import { addDays, dayNumber, formatDate, formatDuration, formatRange, monthShort, todayLocal, weekdayShort } from "@/lib/time";
import { Legend, SessionTabs, SlotGrid, toggleConsecutive, type UISession, type UISlot } from "./slot-picker";

export type FlowResource = { id: string; name: string; subtitle?: string | null; image?: string | null; pricePerHour: number; meta?: string[]; gameIds?: string[] };
export type FlowGame = { id: string; name: string; categoryId: string; platform: string; minPlayers: number; maxPlayers: number; coverUrl?: string | null; hourlyRate?: number | null };
export type FlowCategory = { id: string; name: string };

type Availability = {
  resource: { id: string; name: string; slotMinutes: number; minSlots: number; maxSlots: number; depositPercent: number };
  date: string;
  sessions: UISession[];
  blackout: string | null;
  maxDate: string;
  slots: UISlot[];
};
type Quote = { subtotal: number; discount: number; total: number; depositRequired: number; durationMinutes: number; startsAt: string; endsAt: string; couponError: string | null; coupon: { code: string } | null };
type Me = { name: string; phone: string | null; email: string | null } | null;

const METHOD_LABEL: Record<string, string> = { CASH: "Cash at venue", BKASH: "bKash", NAGAD: "Nagad", ROCKET: "Rocket", BANK: "Bank transfer", CARD: "Card", OTHER: "Other" };

export function BookingFlow(props: {
  type: "TURF" | "GAMING";
  resources: FlowResource[];
  games?: FlowGame[];
  categories?: FlowCategory[];
  initialResourceId?: string | null;
  initialGameId?: string | null;
  methods: string[];
  instructions: Record<string, string>;
  me: Me;
  admin?: boolean;
  days?: number;
}) {
  const { type, resources, games = [], categories = [], methods, instructions, me, admin } = props;
  const router = useRouter();
  const toast = useToast();
  const today = todayLocal();
  const dates = useMemo(() => Array.from({ length: props.days ?? 14 }, (_, i) => addDays(today, i)), [today, props.days]);

  // gaming selection
  const [categoryId, setCategoryId] = useState<string>(() => (props.initialGameId ? games.find((g) => g.id === props.initialGameId)?.categoryId : categories[0]?.id) ?? "");
  const [gameId, setGameId] = useState<string | null>(props.initialGameId ?? null);
  const visibleResources = useMemo(() => (type === "GAMING" && gameId ? resources.filter((r) => r.gameIds?.includes(gameId)) : resources), [type, gameId, resources]);

  const [resourceId, setResourceId] = useState<string | null>(props.initialResourceId ?? (type === "TURF" ? resources[0]?.id ?? null : null));
  const [date, setDate] = useState(today);
  const [session, setSession] = useState("all");
  const [avail, setAvail] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const [checkout, setCheckout] = useState(false);
  const [hold, setHold] = useState<{ token: string; expiresAt: string } | null>(null);
  const [holding, setHolding] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [form, setForm] = useState({ name: me?.name ?? "", phone: me?.phone ?? "", email: me?.email ?? "", note: "", method: methods[0] ?? "CASH", reference: "", players: "" , source: "PHONE", status: "CONFIRMED"});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ id: string; code: string; status: string; access: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (!resourceId) return;
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams({ type, resourceId, date, ...(hold ? { holdToken: hold.token } : {}) });
      const a = await api<Availability>(`/api/v1/availability?${qs}`, { signal: ctl.signal });
      setAvail(a);
      // drop selections that became unavailable
      setSelected((sel) => sel.filter((s) => a.slots.find((x) => x.startsAt === s && (x.status === "AVAILABLE" || x.heldByMe))));
    } catch (e: any) {
      if (e?.name !== "AbortError") setLoadError(errorMessage(e));
    } finally {
      if (!ctl.signal.aborted) setLoading(false);
    }
  }, [type, resourceId, date, hold]);

  useEffect(() => {
    setSelected([]);
  }, [resourceId, date]);
  useEffect(() => {
    load();
  }, [load]);
  // live refresh every 30s while browsing
  useEffect(() => {
    if (checkout || done) return;
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load, checkout, done]);

  // hold countdown
  useEffect(() => {
    if (!hold) return;
    const tick = () => setSecondsLeft(Math.max(0, Math.round((new Date(hold.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [hold]);
  useEffect(() => {
    if (hold && secondsLeft === 0 && checkout) {
      toast.error("Your slot hold expired. Please select again.");
      setCheckout(false);
      setHold(null);
      load();
    }
  }, [secondsLeft, hold, checkout, toast, load]);

  const slots = avail?.slots ?? [];
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of slots) if (s.sessionKey && s.status === "AVAILABLE") c[s.sessionKey] = (c[s.sessionKey] ?? 0) + 1;
    return c;
  }, [slots]);
  const shown = session === "all" ? slots : slots.filter((s) => s.sessionKey === session);
  const selectedSlots = slots.filter((s) => selected.includes(s.startsAt));
  const estTotal = selectedSlots.reduce((a, s) => a + s.price, 0);
  const minSlots = avail?.resource.minSlots ?? 1;
  const maxSlots = avail?.resource.maxSlots ?? 4;
  const resource = resources.find((r) => r.id === resourceId) ?? null;
  const game = games.find((g) => g.id === gameId) ?? null;

  const toggle = (s: UISlot) => setSelected((sel) => toggleConsecutive(slots, sel, s, maxSlots));

  const fetchQuote = useCallback(
    async (code: string | null) => {
      if (!resourceId || !selected.length) return null;
      const q = await api<Quote>("/api/v1/quote", { body: { type, resourceId, date, slotStarts: selected, couponCode: code, phone: form.phone || null, gameId } });
      setQuote(q);
      return q;
    },
    [type, resourceId, date, selected, form.phone, gameId],
  );

  const startCheckout = async () => {
    if (selected.length < minSlots) {
      toast.error(`Please select at least ${minSlots} consecutive slot${minSlots > 1 ? "s" : ""}.`);
      return;
    }
    setHolding(true);
    try {
      const h = await api<{ holdToken: string; expiresAt: string }>("/api/v1/holds", { body: { type, resourceId, date, slotStarts: selected, previousToken: hold?.token ?? null } });
      setHold({ token: h.holdToken, expiresAt: h.expiresAt });
      await fetchQuote(appliedCoupon);
      setCheckout(true);
    } catch (e) {
      toast.error(errorMessage(e));
      load();
    } finally {
      setHolding(false);
    }
  };

  const closeCheckout = () => {
    setCheckout(false);
    if (hold) {
      api(`/api/v1/holds?token=${encodeURIComponent(hold.token)}`, { method: "DELETE" }).catch(() => {});
      setHold(null);
    }
  };

  const applyCoupon = async () => {
    if (!coupon.trim()) return;
    try {
      const q = await fetchQuote(coupon.trim());
      if (q?.couponError) toast.error(q.couponError);
      else {
        setAppliedCoupon(coupon.trim().toUpperCase());
        toast.success("Coupon applied");
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = "Enter your name";
    if (!/^(?:\+?880|0)?1[3-9]\d{8}$/.test(form.phone.replace(/[\s-]/g, ""))) errs.phone = "Enter a valid Bangladesh mobile number (01XXXXXXXXX)";
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) errs.email = "Invalid email";
    if (!admin && form.method !== "CASH" && quote && quote.depositRequired > 0 && !form.reference.trim()) errs.reference = "Enter the transaction ID after you send the advance";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    try {
      const r = await api<{ id: string; code: string; status: string; access: string }>("/api/v1/bookings", {
        body: {
          type,
          resourceId,
          date,
          slotStarts: selected,
          gameId,
          players: form.players ? Number(form.players) : null,
          couponCode: appliedCoupon,
          customer: { name: form.name, phone: form.phone, email: form.email },
          paymentMethod: form.method,
          paymentReference: form.reference || null,
          customerNote: form.note || null,
          holdToken: hold?.token ?? null,
          ...(admin ? { source: form.source, initialStatus: form.status } : {}),
        },
      });
      setDone(r);
      setCheckout(false);
      setHold(null);
      if (admin) {
        toast.success(`Booking ${r.code} created`);
        router.push(`/admin/bookings/${r.id}`);
      } else {
        try {
          localStorage.setItem(`tz_access_${r.id}`, r.access);
        } catch {
          /* private mode */
        }
      }
    } catch (e) {
      if (e instanceof ApiClientError && e.details && typeof e.details === "object") {
        const d = e.details as Record<string, string[]>;
        setErrors(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.[0] ?? "Invalid"])));
      }
      toast.error(errorMessage(e));
      if (e instanceof ApiClientError && e.status === 409) {
        setCheckout(false);
        setHold(null);
        load();
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ───────── Success ─────────
  if (done && !admin) {
    return (
      <div className="mx-auto max-w-lg animate-rise py-6">
        <Card className="overflow-hidden">
          <div className="turf-lines bg-neon/10 p-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-neon text-neon-ink"><Check className="h-7 w-7" strokeWidth={3} /></div>
            <h2 className="h-display mt-4 text-2xl">{done.status === "CONFIRMED" ? "You're booked!" : "Booking received"}</h2>
            <p className="mt-1 text-sm text-muted">{done.status === "CONFIRMED" ? "We've sent the details by SMS." : done.status === "AWAITING_PAYMENT" ? "We'll confirm by SMS once your advance is verified." : "We'll confirm your booking by SMS shortly."}</p>
          </div>
          <div className="space-y-3 p-5 text-sm">
            <Row k="Booking ID" v={<span className="font-mono text-base font-semibold text-neon">{done.code}</span>} />
            <Row k={type === "TURF" ? "Turf" : "Setup"} v={resource?.name} />
            {game && <Row k="Game" v={game.name} />}
            <Row k="Date" v={formatDate(date)} />
            {quote && <Row k="Time" v={formatRange(new Date(quote.startsAt), new Date(quote.endsAt))} />}
            {quote && <Row k="Total" v={formatBDT(quote.total)} />}
          </div>
          <div className="grid gap-2 p-5 pt-0">
            <Link href={`/booking/${done.id}?access=${encodeURIComponent(done.access)}`} className="focus-ring flex h-12 items-center justify-center rounded-xl bg-neon font-semibold text-neon-ink">View booking</Link>
            <Link href="/contact" className="focus-ring flex h-12 items-center justify-center gap-2 rounded-xl border border-line font-semibold"><MapPin className="h-4 w-4" /> Directions to venue</Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="pb-32">
      {/* Gaming: category → game */}
      {type === "GAMING" && (
        <section className="mb-6">
          <StepTitle n={1} title="Choose a game" />
          <div className="scroll-x -mx-4 mb-3 px-4">
            {categories.map((c) => (
              <button key={c.id} onClick={() => { setCategoryId(c.id); setGameId(null); setResourceId(null); }} className={cn("focus-ring h-10 shrink-0 snap-start rounded-full border px-4 text-sm font-medium", categoryId === c.id ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")}>{c.name}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {games.filter((g) => !categoryId || g.categoryId === categoryId).map((g) => (
              <button key={g.id} onClick={() => { setGameId(g.id); setResourceId(null); }} className={cn("focus-ring overflow-hidden rounded-2xl border text-left transition", gameId === g.id ? "border-neon ring-1 ring-neon" : "border-line hover:border-line/100")}>
                <div className="aspect-[16/9] bg-raised bg-cover bg-center" style={g.coverUrl ? { backgroundImage: `url(${g.coverUrl})` } : undefined} />
                <div className="p-3">
                  <p className="truncate font-semibold">{g.name}</p>
                  <p className="text-xs text-muted">{g.platform} · {g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers}–${g.maxPlayers}`} players</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Resource */}
      {(type === "TURF" || gameId) && (
        <section className="mb-6">
          <StepTitle n={type === "TURF" ? 1 : 2} title={type === "TURF" ? "Choose your turf" : "Choose a setup"} />
          {visibleResources.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">No setups currently offer this game.</p>
          ) : (
            <div className="scroll-x -mx-4 px-4">
              {visibleResources.map((r) => (
                <button key={r.id} onClick={() => setResourceId(r.id)} className={cn("focus-ring flex w-[78%] shrink-0 snap-start items-center gap-3 rounded-2xl border p-3 text-left transition sm:w-72", resourceId === r.id ? "border-neon bg-neon/[0.06] ring-1 ring-neon" : "border-line bg-surface")}>
                  <div className="h-14 w-14 shrink-0 rounded-xl bg-raised bg-cover bg-center" style={r.image ? { backgroundImage: `url(${r.image})` } : undefined} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.name}</p>
                    {r.subtitle && <p className="truncate text-xs text-muted">{r.subtitle}</p>}
                    <p className="mt-0.5 text-xs text-neon">from {formatBDT(r.pricePerHour)}/hr</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {resourceId && (
        <>
          <section className="mb-5">
            <StepTitle n={type === "TURF" ? 2 : 3} title="Pick a date" />
            <div className="scroll-x -mx-4 px-4" role="listbox" aria-label="Date">
              {dates.map((d) => (
                <button key={d} role="option" aria-selected={d === date} onClick={() => setDate(d)} className={cn("focus-ring flex h-[72px] w-[60px] shrink-0 snap-start flex-col items-center justify-center rounded-2xl border transition", d === date ? "border-neon bg-neon text-neon-ink" : "border-line bg-surface text-ink")}>
                  <span className={cn("text-[11px] font-medium", d === date ? "text-neon-ink/70" : "text-muted")}>{d === today ? "Today" : weekdayShort(d)}</span>
                  <span className="font-display text-xl font-semibold leading-tight">{dayNumber(d)}</span>
                  <span className={cn("text-[10px]", d === date ? "text-neon-ink/70" : "text-muted")}>{monthShort(d)}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <StepTitle n={type === "TURF" ? 3 : 4} title="Select time" className="mb-0" />
              {avail && <span className="text-xs text-muted">{formatDuration(avail.resource.slotMinutes)} slots · max {maxSlots}</span>}
            </div>
            {avail && avail.sessions.length > 0 && <SessionTabs sessions={avail.sessions} active={session} onChange={setSession} counts={counts} />}
            <div className="my-3"><Legend /></div>
            {loadError ? (
              <div className="rounded-2xl border border-bad/30 bg-bad/5 p-5 text-sm">
                <p className="text-bad">{loadError}</p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={load}>Try again</Button>
              </div>
            ) : avail?.blackout ? (
              <p className="rounded-2xl border border-line p-6 text-center text-sm text-muted">Closed on this date — {avail.blackout}</p>
            ) : !avail && loading ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-raised" />)}</div>
            ) : (
              <div className={cn("transition-opacity", loading && "opacity-60")}><SlotGrid slots={shown} selected={selected} onToggle={toggle} /></div>
            )}
          </section>
        </>
      )}

      {/* Sticky CTA */}
      {resourceId && (
        <div className={cn("fixed inset-x-0 z-40 border-t border-line/70 bg-bg/95 backdrop-blur-xl lg:bottom-0", admin ? "bottom-0 lg:left-64" : "bottom-16")}>
          <div className="container-x flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              {selectedSlots.length ? (
                <>
                  <p className="truncate text-sm font-semibold">{formatRange(new Date(selectedSlots[0].startsAt), new Date(selectedSlots[selectedSlots.length - 1].endsAt))}</p>
                  <p className="text-xs text-muted">{selectedSlots.length} slot{selectedSlots.length > 1 ? "s" : ""} · <span className="font-semibold text-ink">{formatBDT(estTotal)}</span></p>
                </>
              ) : (
                <p className="text-sm text-muted">Select {minSlots > 1 ? `${minSlots}+ consecutive slots` : "one or more slots"}</p>
              )}
            </div>
            <Button size="lg" disabled={!selectedSlots.length} loading={holding} onClick={startCheckout}>Continue</Button>
          </div>
        </div>
      )}

      {/* Checkout */}
      <Sheet
        open={checkout}
        onClose={closeCheckout}
        title={admin ? "New booking" : "Confirm booking"}
        footer={
          <div className="space-y-2">
            {quote && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted">{quote.depositRequired > 0 && !admin ? `Advance now: ${formatBDT(quote.depositRequired)}` : "Total"}</span>
                <span className="font-display text-lg font-semibold">{formatBDT(quote.total)}</span>
              </div>
            )}
            <Button size="lg" className="w-full" loading={submitting} onClick={submit}>{admin ? "Create booking" : "Confirm booking"}</Button>
          </div>
        }
      >
        <div className="space-y-5">
          {hold && !admin && (
            <div className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-sm", secondsLeft < 60 ? "border-warn/40 bg-warn/10 text-warn" : "border-line bg-raised/50 text-muted")}>
              <Timer className="h-4 w-4" /> Slots held for you · {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
            </div>
          )}
          <Card className="space-y-2.5 p-4 text-sm">
            <Row k={type === "TURF" ? "Turf" : "Setup"} v={resource?.name} icon={type === "TURF" ? <MapPin className="h-4 w-4" /> : <Gamepad2 className="h-4 w-4" />} />
            {game && <Row k="Game" v={game.name} />}
            <Row k="Date" v={formatDate(date)} icon={<CalendarDays className="h-4 w-4" />} />
            {quote && <Row k="Time" v={`${formatRange(new Date(quote.startsAt), new Date(quote.endsAt))} · ${formatDuration(quote.durationMinutes)}`} icon={<Clock className="h-4 w-4" />} />}
            <hr className="border-line/60" />
            {quote && (
              <>
                <Row k="Subtotal" v={formatBDT(quote.subtotal)} />
                {quote.discount > 0 && <Row k={`Discount (${quote.coupon?.code})`} v={<span className="text-ok">−{formatBDT(quote.discount)}</span>} />}
                <Row k="Total" v={<span className="font-semibold">{formatBDT(quote.total)}</span>} />
                {quote.depositRequired > 0 && <Row k={`Advance (${avail?.resource.depositPercent}%)`} v={formatBDT(quote.depositRequired)} />}
                {quote.depositRequired > 0 && <Row k="Pay at venue" v={formatBDT(quote.total - quote.depositRequired)} />}
              </>
            )}
          </Card>

          <div className="grid gap-3">
            <Field label="Full name" htmlFor="bk-name" error={errors.name}>
              <Input id="bk-name" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Mobile number" htmlFor="bk-phone" error={errors.phone} hint="Booking confirmation is sent by SMS">
              <Input id="bk-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Email (optional)" htmlFor="bk-email" error={errors.email}>
              <Input id="bk-email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            {type === "GAMING" && game && (
              <Field label="Players" htmlFor="bk-players">
                <Input id="bk-players" type="number" min={game.minPlayers} max={game.maxPlayers} inputMode="numeric" value={form.players} onChange={(e) => setForm({ ...form, players: e.target.value })} placeholder={`${game.minPlayers}–${game.maxPlayers}`} />
              </Field>
            )}
          </div>

          <div>
            <p className="label mb-1.5">Coupon</p>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <Input className="pl-9 uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="Enter code" aria-label="Coupon code" />
              </div>
              <Button variant="secondary" onClick={applyCoupon} disabled={!coupon.trim()}>Apply</Button>
            </div>
          </div>

          <fieldset>
            <legend className="label mb-2">Payment method</legend>
            <div className="grid grid-cols-2 gap-2">
              {methods.map((m) => (
                <label key={m} className={cn("focus-within:ring-2 focus-within:ring-neon/60 flex h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-medium", form.method === m ? "border-neon bg-neon/[0.07] text-ink" : "border-line text-muted")}>
                  <input type="radio" name="method" className="sr-only" checked={form.method === m} onChange={() => setForm({ ...form, method: m })} />
                  <span className={cn("grid h-4 w-4 place-items-center rounded-full border", form.method === m ? "border-neon" : "border-line")}>{form.method === m && <span className="h-2 w-2 rounded-full bg-neon" />}</span>
                  {METHOD_LABEL[m] ?? m}
                </label>
              ))}
            </div>
            {form.method !== "CASH" && (
              <div className="mt-3 space-y-3 rounded-xl border border-line bg-raised/40 p-3 text-sm">
                {instructions[form.method] && <p className="text-muted">{instructions[form.method]}{quote?.depositRequired ? ` Amount: ${formatBDT(quote.depositRequired)}.` : ""}</p>}
                <Field label="Transaction ID" htmlFor="bk-ref" error={errors.reference}>
                  <Input id="bk-ref" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="e.g. 9BX7K2LQ1M" autoCapitalize="characters" />
                </Field>
              </div>
            )}
          </fieldset>

          {admin && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Source"><select className="input" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>{["PHONE", "WALK_IN", "ADMIN"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></Field>
              <Field label="Initial status"><select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{["CONFIRMED", "RESERVED", "PENDING"].map((s) => <option key={s}>{s}</option>)}</select></Field>
            </div>
          )}

          <Field label="Note (optional)" htmlFor="bk-note">
            <Textarea id="bk-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={type === "TURF" ? "Team name, bibs needed…" : "Anything we should know"} />
          </Field>
          <p className="text-xs text-muted">By booking you agree to our cancellation policy. {me ? null : <>Have an account? <Link className="text-neon" href="/login?next=/book">Sign in</Link> to track bookings and request match footage.</>}</p>
        </div>
      </Sheet>
    </div>
  );
}

function StepTitle({ n, title, className }: { n: number; title: string; className?: string }) {
  return (
    <h2 className={cn("mb-3 flex items-center gap-2.5 font-display text-base font-semibold", className)}>
      <span className="grid h-6 w-6 place-items-center rounded-full bg-neon/15 text-xs text-neon">{n}</span>
      {title}
    </h2>
  );
}

function Row({ k, v, icon }: { k: string; v: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="flex items-center gap-2 text-muted">{icon}{k}</span>
      <span className="text-right">{v}</span>
    </div>
  );
}

