// Asia/Dhaka is UTC+6 with no daylight saving, so a fixed offset is exact.
export const TZ = "Asia/Dhaka";
export const TZ_OFFSET_MIN = 6 * 60;
const MS_MIN = 60_000;

/** "YYYY-MM-DD" (local) + minutes from local midnight -> UTC Date. Minutes may exceed 1440 (next day). */
export function localToUtc(localDate: string, minute: number): Date {
  const [y, m, d] = localDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0) + (minute - TZ_OFFSET_MIN) * MS_MIN);
}

/** UTC Date -> { date: "YYYY-MM-DD", minute, dayOfWeek } in Asia/Dhaka. */
export function utcToLocal(date: Date): { date: string; minute: number; dayOfWeek: number } {
  const shifted = new Date(date.getTime() + TZ_OFFSET_MIN * MS_MIN);
  const y = shifted.getUTCFullYear();
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return {
    date: `${y}-${mo}-${d}`,
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    dayOfWeek: shifted.getUTCDay(),
  };
}

export function todayLocal(now = new Date()): string {
  return utcToLocal(now).date;
}

export function addDays(localDate: string, days: number): string {
  return utcToLocal(new Date(localToUtc(localDate, 0).getTime() + days * 1440 * MS_MIN)).date;
}

export function dayOfWeek(localDate: string): number {
  return utcToLocal(localToUtc(localDate, 0)).dayOfWeek;
}

export function isValidLocalDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return utcToLocal(localToUtc(s, 0)).date === s;
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * MS_MIN);
}

export function diffMinutes(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / MS_MIN);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** DD MMM YYYY */
export function formatDate(input: Date | string): string {
  const local = typeof input === "string" ? input : utcToLocal(input).date;
  const [y, m, d] = local.split("-");
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

export function weekdayShort(localDate: string): string {
  return DAYS[dayOfWeek(localDate)];
}

export function dayNumber(localDate: string): string {
  return localDate.slice(8, 10);
}

export function monthShort(localDate: string): string {
  return MONTHS[Number(localDate.slice(5, 7)) - 1];
}

/** minute-of-day -> "6:00 AM" (12-hour). 1440 renders as 12:00 AM. */
export function formatMinute(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const suffix = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${suffix}`;
}

export function formatTime(d: Date): string {
  return formatMinute(utcToLocal(d).minute);
}

export function formatDateTime(d: Date): string {
  return `${formatDate(d)}, ${formatTime(d)}`;
}

export function formatRange(start: Date, end: Date): string {
  return `${formatTime(start)} – ${formatTime(end)}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** "HH:MM" -> minutes */
export function parseHHMM(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function toHHMM(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
