"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Input, Textarea, Toggle } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";

export type SettingField = { key: string; label: string; type: "text" | "textarea" | "number" | "boolean" | "list" | "methods" | "json"; hint?: string };

const METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "OTHER"];

export function SettingsSection({ title, fields, values }: { title: string; fields: SettingField[]; values: Record<string, any> }) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.key, f.type === "list" ? (values[f.key] ?? []).join(", ") : f.type === "json" ? JSON.stringify(values[f.key] ?? {}, null, 2) : values[f.key]])));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const body: Record<string, unknown> = {};
    try {
      for (const f of fields) {
        const x = v[f.key];
        body[f.key] = f.type === "number" ? Number(x) : f.type === "list" ? String(x).split(",").map((s) => s.trim()).filter(Boolean) : f.type === "json" ? JSON.parse(x) : x;
      }
    } catch {
      toast.error("One of the JSON fields is not valid JSON");
      return;
    }
    setBusy(true);
    try {
      await api("/api/v1/admin/settings", { method: "PATCH", body });
      toast.success(`${title} saved`);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-5">
      <p className="mb-4 font-semibold">{title}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint} className={f.type === "textarea" || f.type === "json" || f.type === "methods" ? "sm:col-span-2" : ""}>
            {f.type === "boolean" ? (
              <div className="flex h-11 items-center"><Toggle checked={!!v[f.key]} onChange={(x) => setV({ ...v, [f.key]: x })} label={f.label} /></div>
            ) : f.type === "textarea" ? (
              <Textarea rows={3} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            ) : f.type === "json" ? (
              <Textarea rows={6} className="font-mono text-xs" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            ) : f.type === "methods" ? (
              <div className="flex flex-wrap gap-2">
                {METHODS.map((m) => {
                  const on = (v[f.key] as string[]).includes(m);
                  return <button type="button" key={m} aria-pressed={on} onClick={() => setV({ ...v, [f.key]: on ? v[f.key].filter((x: string) => x !== m) : [...v[f.key], m] })} className={`focus-ring h-9 rounded-full border px-3 text-sm ${on ? "border-neon bg-neon/10 text-neon" : "border-line text-muted"}`}>{m}</button>;
                })}
              </div>
            ) : (
              <Input type={f.type === "number" ? "number" : "text"} step="any" value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
      <Button className="mt-5" loading={busy} onClick={save}>Save</Button>
    </Card>
  );
}
