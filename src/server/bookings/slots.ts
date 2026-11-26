// Pure scheduling helpers (no DB) — unit tested in tests/slots.test.ts.
import { addMinutes, formatMinute, localToUtc } from "@/lib/time";
import type { ResourceConfig, SessionCat } from "./types";

export type GridSlot = { startMinute: number; startsAt: Date; endsAt: Date };

/** Effective close minute relative to the operating day's midnight (handles overnight hours). */
export function effectiveClose(open: number, close: number): number {
  return close <= open ? close + 1440 : close;
}

/** Generates the slot grid for an operating day. Step = slot + buffer; each slot lasts slotMinutes. */
export function generateGrid(cfg: Pick<ResourceConfig, "openMinute" | "closeMinute" | "slotMinutes" | "bufferMinutes">, localDate: string): GridSlot[] {
  const out: GridSlot[] = [];
  const close = effectiveClose(cfg.openMinute, cfg.closeMinute);
  const step = cfg.slotMinutes + Math.max(0, cfg.bufferMinutes);
  if (cfg.slotMinutes <= 0 || step <= 0) return out;
  for (let m = cfg.openMinute; m + cfg.slotMinutes <= close; m += step) {
    const startsAt = localToUtc(localDate, m);
    out.push({ startMinute: m, startsAt, endsAt: addMinutes(startsAt, cfg.slotMinutes) });
  }
  return out;
}

/** True when minute-of-day m falls in [start, end), with wrap-around when end <= start. */
export function inMinuteRange(m: number, start: number, end: number): boolean {
  const x = ((m % 1440) + 1440) % 1440;
  const s = start % 1440;
  const e = end === 1440 ? 1440 : end % 1440;
  if (s === e) return true; // full day
  return s < e ? x >= s && x < e : x >= s || x < e;
}

export function classifySession(startMinute: number, sessions: SessionCat[]): SessionCat | null {
  return [...sessions].sort((a, b) => a.sortOrder - b.sortOrder).find((s) => inMinuteRange(startMinute, s.startMinute, s.endMinute)) ?? null;
}

export function slotLabel(startMinute: number) {
  return formatMinute(startMinute);
}

/**
 * Validates a set of chosen slot starts: must exist in the grid, be consecutive,
 * and respect min/max slot counts. Returns the sorted grid slots.
 */
export function validateSelection(
  grid: GridSlot[],
  selectedStarts: string[],
  cfg: Pick<ResourceConfig, "minSlots" | "maxSlots">,
): { ok: true; slots: GridSlot[] } | { ok: false; error: string } {
  if (!selectedStarts.length) return { ok: false, error: "Select at least one time slot" };
  const unique = [...new Set(selectedStarts)];
  const idx = unique
    .map((s) => grid.findIndex((g) => g.startsAt.toISOString() === new Date(s).toISOString()))
    .sort((a, b) => a - b);
  if (idx.some((i) => i < 0)) return { ok: false, error: "One or more selected slots are not valid for this date" };
  for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) return { ok: false, error: "Selected slots must be consecutive" };
  if (idx.length < cfg.minSlots) return { ok: false, error: `Minimum booking is ${cfg.minSlots} slot(s)` };
  if (idx.length > cfg.maxSlots) return { ok: false, error: `Maximum booking is ${cfg.maxSlots} slot(s)` };
  return { ok: true, slots: idx.map((i) => grid[i]) };
}

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart < bEnd && aEnd > bStart;
}
