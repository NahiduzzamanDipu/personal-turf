"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/components/ui";

/** Simple tab strip for admin sections that group several screens. */
export function Tabs({ tabs }: { tabs: { key: string; label: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.key);
  return (
    <div>
      <div className="scroll-x mb-5 border-b border-line/60" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => setActive(t.key)} className={cn("focus-ring -mb-px h-11 shrink-0 border-b-2 px-3 text-sm font-medium", active === t.key ? "border-neon text-ink" : "border-transparent text-muted hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.key} role="tabpanel" hidden={active !== t.key}>
          {active === t.key && t.content}
        </div>
      ))}
    </div>
  );
}
