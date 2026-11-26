import { formatBDT } from "@/lib/money";
import { dayNumber, monthShort } from "@/lib/time";

/**
 * Dependency-free SVG charts. One accent (neon) for the primary series, a muted
 * secondary, gridlines in --line. Values are labelled in tooltips via <title>.
 */
export function BarChart({ data, valueKey, labelKey, money, height = 180, secondaryKey }: { data: Record<string, any>[]; valueKey: string; labelKey: string; money?: boolean; height?: number; secondaryKey?: string }) {
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey]) + (secondaryKey ? Number(d[secondaryKey]) : 0)));
  const w = 100 / Math.max(1, data.length);
  const fmt = (v: number) => (money ? formatBDT(v) : String(v));
  const showEvery = Math.ceil(data.length / 10);
  return (
    <figure>
      <svg viewBox={`0 0 100 ${height / 3}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`Bar chart of ${valueKey}`}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={(height / 3) * g} y2={(height / 3) * g} stroke="rgb(var(--line))" strokeWidth="0.15" vectorEffect="non-scaling-stroke" />)}
        {data.map((d, i) => {
          const v = Number(d[valueKey]);
          const s = secondaryKey ? Number(d[secondaryKey]) : 0;
          const h1 = (v / max) * (height / 3);
          const h2 = (s / max) * (height / 3);
          return (
            <g key={i}>
              <title>{`${d[labelKey]}: ${fmt(v)}${secondaryKey ? ` / ${s}` : ""}`}</title>
              <rect x={i * w + w * 0.15} width={w * 0.7} y={height / 3 - h1} height={Math.max(h1, v ? 0.4 : 0)} rx="0.6" fill="rgb(var(--neon))" opacity="0.9" />
              {secondaryKey && s > 0 && <rect x={i * w + w * 0.15} width={w * 0.7} y={height / 3 - h1 - h2} height={h2} rx="0.6" fill="rgb(var(--info))" opacity="0.8" />}
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex text-[10px] text-muted">
        {data.map((d, i) => (
          <span key={i} className="flex-1 text-center tabular-nums">{i % showEvery === 0 ? (/^\d{4}-\d{2}-\d{2}$/.test(d[labelKey]) ? `${dayNumber(d[labelKey])} ${monthShort(d[labelKey])}` : d[labelKey]) : ""}</span>
        ))}
      </div>
    </figure>
  );
}

/** Horizontal bars for ranked categories (revenue by facility, method, game…). */
export function RankBars({ items, money, empty = "No data for this period" }: { items: { key: string; value: number }[]; money?: boolean; empty?: string }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-3">
      {items.slice(0, 8).map((i) => (
        <li key={i.key}>
          <div className="mb-1 flex justify-between gap-2 text-sm"><span className="truncate">{i.key.replace(/_/g, " ")}</span><span className="tabular-nums text-muted">{money ? formatBDT(i.value) : i.value}</span></div>
          <div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full bg-neon" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function HourHeat({ data }: { data: { hour: number; bookings: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.bookings));
  const label = (h: number) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);
  return (
    <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
      {data.map((d) => (
        <div key={d.hour} className="flex flex-col items-center gap-1" title={`${label(d.hour)}: ${d.bookings} bookings`}>
          <div className="h-10 w-full rounded-md" style={{ background: `rgb(var(--neon) / ${0.06 + (d.bookings / max) * 0.85})` }} />
          <span className="text-[10px] text-muted">{label(d.hour)}</span>
        </div>
      ))}
    </div>
  );
}
