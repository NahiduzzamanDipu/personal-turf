"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui";

/** Minimal GET explorer against this server (same-origin, uses your session if signed in). */
export function ApiExplorer() {
  const [path, setPath] = useState("/api/v1/admin/options/turfs");
  const [out, setOut] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!path.startsWith("/api/v1/")) return setOut("Path must start with /api/v1/");
    setBusy(true);
    try {
      const r = await fetch(path, { credentials: "same-origin" });
      const t = await r.text();
      try {
        setOut(`HTTP ${r.status}\n${JSON.stringify(JSON.parse(t), null, 2)}`);
      } catch {
        setOut(`HTTP ${r.status}\n${t.slice(0, 4000)}`);
      }
    } catch (e) {
      setOut(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card p-4">
      <div className="flex gap-2"><span className="grid h-11 place-items-center rounded-xl bg-info/15 px-3 font-mono text-xs text-info">GET</span><Input value={path} onChange={(e) => setPath(e.target.value)} className="font-mono text-sm" aria-label="API path" /><Button loading={busy} onClick={run}>Send</Button></div>
      {out && <pre className="mt-3 max-h-96 overflow-auto rounded-xl bg-raised p-3 text-xs">{out}</pre>}
      <p className="mt-2 text-xs text-muted">Admin endpoints require signing in as staff. Try <code>/api/v1/availability?type=TURF&amp;resourceId=…&amp;date=…</code> after copying a turf id.</p>
    </div>
  );
}
