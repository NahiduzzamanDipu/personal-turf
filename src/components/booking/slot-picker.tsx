"use client";

import { cn } from "@/components/ui";
import { formatBDT } from "@/lib/money";

export type UISlot = { startsAt: string; endsAt: string; startMinute: number; label: string; sessionKey: string | null; status: "AVAILABLE" | "BOOKED" | "PENDING" | "UNAVAILABLE" | "MAINTENANCE"; pricePerHour: number; price: number; priceLabel: string; heldByMe?: boolean };
export type UISession = { key: string; name: string; nameBn?: string | null; startMinute: number; endMinute: number };

const STATUS_STYLE: Record<UISlot["status"], string> = {
  AVAILABLE: "border-ok/35 bg-ok/[0.07] text-ink hover:border-ok hover:bg-ok/15",
  BOOKED: "border-bad/25 bg-bad/[0.08] text-bad/80 line-through decoration-bad/40",
  PENDING: "border-warn/30 bg-warn/[0.08] text-warn/90",
  UNAVAILABLE: "border-line/60 bg-white/[0.02] text-muted/60",
  MAINTENANCE: "border-line/60 bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgb(255_255_255/0.04)_6px,rgb(255_255_255/0.04)_12px)] text-muted/70",
};
const STATUS_TEXT: Record<UISlot["status"], string> = { AVAILABLE: "Available", BOOKED: "Booked", PENDING: "Reserved", UNAVAILABLE: "Unavailable", MAINTENANCE: "Maintenance" };

export function Legend() {
  const items: [string, string][] = [["bg-ok", "Available"], ["bg-info", "Selected"], ["bg-warn", "Pending"], ["bg-bad", "Booked"], ["bg-muted/50", "Unavailable"]];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted" aria-label="Slot colours">
      {items.map(([c, l]) => (
        <li key={l} className="flex items-center gap-1.5"><span className={cn("h-2.5 w-2.5 rounded-full", c)} />{l}</li>
      ))}
    </ul>
  );
}

export function SessionTabs({ sessions, active, onChange, counts }: { sessions: UISession[]; active: string; onChange: (k: string) => void; counts: Record<string, number> }) {
  const tabs = [{ key: "all", name: "All" }, ...sessions];
  return (
    <div className="scroll-x -mx-4 px-4 pb-1" role="tablist" aria-label="Session">
      {tabs.map((s) => (
        <button key={s.key} role="tab" aria-selected={active === s.key} onClick={() => onChange(s.key)} className={cn("focus-ring flex h-10 shrink-0 snap-start items-center gap-2 rounded-full border px-4 text-sm font-medium transition", active === s.key ? "border-neon bg-neon/10 text-neon" : "border-line text-muted hover:text-ink")}>
          {s.name}
          {s.key !== "all" && <span className="rounded-full bg-white/5 px-1.5 text-[11px] tabular-nums">{counts[s.key] ?? 0}</span>}
        </button>
      ))}
    </div>
  );
}

export function SlotGrid({ slots, selected, onToggle }: { slots: UISlot[]; selected: string[]; onToggle: (s: UISlot) => void }) {
  if (!slots.length) return <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">No slots in this session.</p>;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {slots.map((s) => {
        const isSel = selected.includes(s.startsAt);
        const selectable = s.status === "AVAILABLE";
        return (
          <li key={s.startsAt}>
            <button
              type="button"
              disabled={!selectable}
              onClick={() => onToggle(s)}
              aria-pressed={isSel}
              aria-label={`${s.label}, ${isSel ? "selected" : STATUS_TEXT[s.status]}, ${formatBDT(s.price)}`}
              className={cn(
                "focus-ring relative flex min-h-[64px] w-full flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] disabled:cursor-not-allowed",
                isSel ? "border-info bg-info/20 text-ink ring-1 ring-info" : STATUS_STYLE[s.status],
              )}
            >
              <span className="text-[15px] font-semibold tabular-nums">{s.label}</span>
              <span className="mt-0.5 flex w-full items-center justify-between text-[11px]">
                <span className={cn(isSel ? "text-info" : "opacity-80")}>{isSel ? "Selected" : s.status === "AVAILABLE" ? formatBDT(s.price) : STATUS_TEXT[s.status]}</span>
                {s.status === "AVAILABLE" && s.priceLabel !== "STANDARD" && !isSel && <span className="rounded bg-white/5 px-1 text-[10px] uppercase tracking-wide text-muted">{s.priceLabel.replace("_", "-").toLowerCase()}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Keeps the selection a consecutive run; clicking outside the run starts a new one. */
export function toggleConsecutive(all: UISlot[], selected: string[], s: UISlot, maxSlots: number): string[] {
  const idx = (iso: string) => all.findIndex((x) => x.startsAt === iso);
  if (selected.includes(s.startsAt)) {
    const sorted = [...selected].sort((a, b) => idx(a) - idx(b));
    // only allow removing from the ends to keep it contiguous
    if (sorted[0] === s.startsAt) return sorted.slice(1);
    if (sorted[sorted.length - 1] === s.startsAt) return sorted.slice(0, -1);
    return [s.startsAt];
  }
  if (!selected.length) return [s.startsAt];
  const sorted = [...selected].sort((a, b) => idx(a) - idx(b));
  const first = idx(sorted[0]);
  const last = idx(sorted[sorted.length - 1]);
  const i = idx(s.startsAt);
  if ((i === last + 1 || i === first - 1) && sorted.length < maxSlots) return i > last ? [...sorted, s.startsAt] : [s.startsAt, ...sorted];
  return [s.startsAt];
}
