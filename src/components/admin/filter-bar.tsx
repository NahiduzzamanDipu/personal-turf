"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Filter, Search, X } from "lucide-react";
import { Button, Input, Select, cn } from "@/components/ui";

export type FilterDef = { key: string; label: string; type: "select" | "date"; options?: { value: string; label: string }[] };

/** URL-driven filters (shareable, back-button friendly). Collapsible on mobile. */
export function FilterBar({ filters, searchPlaceholder = "Search…" }: { filters: FilterDef[]; searchPlaceholder?: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(sp.get("q") ?? "");
  const active = filters.filter((f) => sp.get(f.key)).length;

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    next.delete("page");
    router.push(`${path}?${next}`);
  };

  return (
    <div className="mb-4 space-y-2">
      <div className="flex gap-2">
        <form className="relative flex-1" onSubmit={(e) => { e.preventDefault(); update({ q }); }}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label="Search" />
        </form>
        <Button variant="secondary" className="md:hidden" onClick={() => setOpen(!open)} aria-expanded={open}><Filter className="h-4 w-4" />{active > 0 && <span className="rounded-full bg-neon px-1.5 text-[11px] text-neon-ink">{active}</span>}</Button>
      </div>
      <div className={cn("grid gap-2 sm:grid-cols-2 md:grid md:grid-cols-3 xl:grid-cols-6", open ? "grid" : "hidden md:grid")}>
        {filters.map((f) =>
          f.type === "date" ? (
            <label key={f.key} className="flex flex-col gap-1"><span className="label">{f.label}</span><Input type="date" value={sp.get(f.key) ?? ""} onChange={(e) => update({ [f.key]: e.target.value })} /></label>
          ) : (
            <label key={f.key} className="flex flex-col gap-1">
              <span className="label">{f.label}</span>
              <Select value={sp.get(f.key) ?? ""} onChange={(e) => update({ [f.key]: e.target.value })}>
                <option value="">All</option>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </label>
          ),
        )}
        {(active > 0 || sp.get("q")) && (
          <div className="flex items-end"><Button variant="ghost" onClick={() => { setQ(""); router.push(path); }}><X className="h-4 w-4" /> Clear</Button></div>
        )}
      </div>
    </div>
  );
}
