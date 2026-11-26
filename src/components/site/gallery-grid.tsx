"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { cn } from "@/components/ui";

type Item = { id: string; title: string; category: string; mediaType: string; url: string; thumbUrl: string | null; alt: string | null };

export function GalleryGrid({ items }: { items: Item[] }) {
  const cats = ["ALL", ...new Set(items.map((i) => i.category))];
  const [cat, setCat] = useState("ALL");
  const [open, setOpen] = useState<number | null>(null);
  const shown = cat === "ALL" ? items : items.filter((i) => i.category === cat);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((o) => (o === null ? o : (o + 1) % shown.length));
      if (e.key === "ArrowLeft") setOpen((o) => (o === null ? o : (o - 1 + shown.length) % shown.length));
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, shown.length]);

  const cur = open !== null ? shown[open] : null;
  return (
    <>
      <div className="scroll-x mb-5" role="tablist">
        {cats.map((c) => (
          <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)} className={cn("focus-ring h-9 shrink-0 rounded-full border px-4 text-sm capitalize", cat === c ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")}>{c.toLowerCase()}</button>
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((i, idx) => (
          <li key={i.id}>
            <button onClick={() => setOpen(idx)} className="focus-ring group relative block aspect-square w-full overflow-hidden rounded-2xl bg-raised">
              <span className="absolute inset-0 bg-cover bg-center transition duration-500 group-hover:scale-105" style={{ backgroundImage: `url(${i.thumbUrl ?? i.url})` }} role="img" aria-label={i.alt ?? i.title} />
              {i.mediaType === "VIDEO" && <span className="absolute inset-0 grid place-items-center"><Play className="h-10 w-10 rounded-full bg-black/60 p-2.5 text-white" /></span>}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2.5 text-left text-xs font-medium opacity-0 transition group-hover:opacity-100">{i.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {cur && (
        <div className="fixed inset-0 z-[95] flex animate-fade-in flex-col bg-black/95" role="dialog" aria-modal="true" aria-label={cur.title}>
          <div className="flex items-center justify-between p-3">
            <p className="text-sm text-muted">{cur.title}</p>
            <button onClick={() => setOpen(null)} className="focus-ring grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button>
          </div>
          <div className="relative flex flex-1 items-center justify-center px-2 pb-8">
            {cur.mediaType === "VIDEO" ? (
              <video src={cur.url} controls autoPlay playsInline className="max-h-full max-w-full rounded-xl" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cur.url} alt={cur.alt ?? cur.title} className="max-h-full max-w-full rounded-xl object-contain" />
            )}
            <button onClick={() => setOpen((o) => (o! - 1 + shown.length) % shown.length)} className="focus-ring absolute left-2 grid h-11 w-11 place-items-center rounded-full bg-white/10" aria-label="Previous"><ChevronLeft /></button>
            <button onClick={() => setOpen((o) => (o! + 1) % shown.length)} className="focus-ring absolute right-2 grid h-11 w-11 place-items-center rounded-full bg-white/10" aria-label="Next"><ChevronRight /></button>
          </div>
        </div>
      )}
    </>
  );
}
