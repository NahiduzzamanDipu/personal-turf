"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Plug, RefreshCw, Send } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Select, Textarea, Toggle, cn } from "@/components/ui";
import { Confirm, Sheet, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime } from "@/lib/time";

export type IntegrationView = {
  key: string; name: string; provider: string; category: string; isEnabled: boolean; environment: string; status: string; timeoutMs: number;
  lastSuccessAt: string | null; lastErrorAt: string | null; lastError: string | null; requestCount: number; errorCount: number;
  config: Record<string, string>; secretsSet: Record<string, boolean>;
  def: { configFields: { key: string; label: string; placeholder?: string; help?: string }[]; secretFields: { key: string; label: string }[]; docs: string; status: string } | null;
};

const TONE: Record<string, "green" | "orange" | "red" | "gray"> = { OK: "green", DEGRADED: "orange", DOWN: "red", UNCONFIGURED: "gray" };

export function IntegrationCards({ items }: { items: IntegrationView[] }) {
  const router = useRouter();
  const toast = useToast();
  const [edit, setEdit] = useState<IntegrationView | null>(null);
  const [form, setForm] = useState<{ isEnabled: boolean; environment: string; timeoutMs: string; config: Record<string, string>; secrets: Record<string, string> }>({ isEnabled: false, environment: "production", timeoutMs: "10000", config: {}, secrets: {} });
  const [busy, setBusy] = useState<string | null>(null);
  const open = (i: IntegrationView) => {
    setEdit(i);
    setForm({ isEnabled: i.isEnabled, environment: i.environment, timeoutMs: String(i.timeoutMs), config: { ...i.config }, secrets: {} });
  };
  const save = async () => {
    if (!edit) return;
    setBusy("save");
    try {
      await api(`/api/v1/admin/integrations/${edit.key}`, { method: "PATCH", body: { isEnabled: form.isEnabled, environment: form.environment, timeoutMs: Number(form.timeoutMs), config: form.config, secrets: form.secrets } });
      toast.success("Integration saved");
      setEdit(null);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const test = async (key: string) => {
    setBusy("test" + key);
    try {
      const r = await api<{ ok: boolean; message: string }>(`/api/v1/admin/integrations/${key}`, { method: "POST" });
      r.ok ? toast.success(r.message) : toast.error(r.message);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => (
          <Card key={i.key} className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{i.name}</p>
                <p className="text-xs text-muted">{i.provider} · {i.category.toLowerCase()}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Badge tone={i.isEnabled ? TONE[i.status] ?? "gray" : "gray"}>{i.isEnabled ? i.status.toLowerCase() : "disabled"}</Badge>
                {i.def?.status === "AWAITING_CREDENTIALS" && i.status === "UNCONFIGURED" && <Badge tone="orange">needs credentials</Badge>}
                {i.def?.status === "FUTURE" && <Badge>future-ready</Badge>}
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-muted">Requests</dt><dd>{i.requestCount}</dd></div>
              <div><dt className="text-muted">Errors</dt><dd className={i.errorCount ? "text-bad" : ""}>{i.errorCount}</dd></div>
              <div><dt className="text-muted">Last success</dt><dd>{i.lastSuccessAt ? formatDateTime(new Date(i.lastSuccessAt)) : "—"}</dd></div>
              <div><dt className="text-muted">Config</dt><dd>{i.def && i.def.secretFields.every((f) => i.secretsSet[f.key]) && i.def.configFields.every((f) => !/url$|senderId/i.test(f.key) || f.key === "balanceUrl" || i.config[f.key]) ? "Complete" : i.def?.secretFields.length || i.def?.configFields.length ? "Incomplete" : "n/a"}</dd></div>
            </dl>
            {i.lastError && <p className="mt-2 line-clamp-2 text-xs text-bad">Last error: {i.lastError}</p>}
            <div className="mt-auto flex gap-2 pt-4">
              {i.def && (i.def.configFields.length > 0 || i.def.secretFields.length > 0 || i.key !== "cctv.hikvision") && i.def.status !== "FUTURE" && <Button size="sm" variant="secondary" onClick={() => open(i)}>Configure</Button>}
              {i.def?.status !== "FUTURE" && <Button size="sm" variant="ghost" loading={busy === "test" + i.key} onClick={() => test(i.key)}><RefreshCw className="h-4 w-4" /> Test</Button>}
            </div>
          </Card>
        ))}
      </div>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.name ?? ""} wide footer={<Button className="w-full" loading={busy === "save"} onClick={save}>Save</Button>}>
        {edit && (
          <div className="grid gap-4">
            {edit.def?.docs && <p className="rounded-xl border border-line bg-raised/40 p-3 text-sm text-muted">{edit.def.docs}</p>}
            <div className="flex items-center justify-between"><span className="text-sm font-medium">Enabled</span><Toggle checked={form.isEnabled} onChange={(v) => setForm({ ...form, isEnabled: v })} label="Enabled" /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Environment"><Select value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })}><option value="production">Production</option><option value="sandbox">Sandbox / test</option></Select></Field>
              <Field label="Timeout (ms)"><Input type="number" value={form.timeoutMs} onChange={(e) => setForm({ ...form, timeoutMs: e.target.value })} /></Field>
            </div>
            {edit.def?.configFields.map((f) => (
              <Field key={f.key} label={f.label} hint={f.help}><Input value={form.config[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => setForm({ ...form, config: { ...form.config, [f.key]: e.target.value } })} /></Field>
            ))}
            {edit.def?.secretFields.map((f) => (
              <Field key={f.key} label={f.label} hint={edit.secretsSet[f.key] ? "Stored (encrypted). Leave blank to keep it." : "Not set"}>
                <Input type="password" autoComplete="new-password" value={form.secrets[f.key] ?? ""} placeholder={edit.secretsSet[f.key] ? "••••••••" : ""} onChange={(e) => setForm({ ...form, secrets: { ...form.secrets, [f.key]: e.target.value } })} />
              </Field>
            ))}
          </div>
        )}
      </Sheet>
    </>
  );
}

export function SmsTester({ configured }: { configured: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState("Test message from the booking system.");
  const [busy, setBusy] = useState(false);
  return (
    <Card className="space-y-3 p-5">
      <p className="font-semibold">Send test SMS</p>
      {!configured && <p className="text-sm text-warn">BulkSMSBD isn't configured yet — set the send URL, sender ID and API key under API & Integrations.</p>}
      <Field label="Mobile"><Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" /></Field>
      <Field label={`Message (${msg.length} chars)`}><Textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
      <Button disabled={!configured} loading={busy} onClick={async () => { setBusy(true); try { const r = await api<{ ok: boolean; message: string }>("/api/v1/admin/sms/test", { body: { phone, message: msg } }); r.ok ? toast.success(r.message) : toast.error(r.message); router.refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><Send className="h-4 w-4" /> Send</Button>
    </Card>
  );
}

export function RetryButton({ id }: { id: string }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <Button size="sm" variant="ghost" loading={busy} onClick={async () => { setBusy(true); try { await api(`/api/v1/admin/notifications/${id}/retry`, { method: "POST" }); toast.success("Re-queued"); router.refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button>;
}

export function ApiKeys({ keys, scopes }: { keys: { id: string; name: string; prefix: string; scopes: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }[]; scopes: { key: string; label: string }[] }) {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [sel, setSel] = useState<string[]>(["bookings.view"]);
  const [created, setCreated] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => { setOpen(true); setCreated(null); setName(""); }}><KeyRound className="h-4 w-4" /> New API key</Button></div>
      {!keys.length ? <EmptyState icon={<Plug className="h-5 w-5" />} title="No API keys" body="Create a scoped key for server-to-server access to the admin API." /> : (
        <div className="card divide-y divide-line/60">
          {keys.map((k) => (
            <div key={k.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div className="min-w-0"><p className="font-medium">{k.name} <span className="font-mono text-xs text-muted">tzk_{k.prefix}_…</span></p><p className="truncate text-xs text-muted">{k.scopes.split(",").join(" · ")}</p><p className="text-xs text-muted">Created {formatDateTime(new Date(k.createdAt))}{k.lastUsedAt ? ` · last used ${formatDateTime(new Date(k.lastUsedAt))}` : " · never used"}</p></div>
              {k.revokedAt ? <Badge>revoked</Badge> : <Button size="sm" variant="danger" onClick={() => setRevoke(k.id)}>Revoke</Button>}
            </div>
          ))}
        </div>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="New API key" wide footer={!created && <Button className="w-full" loading={busy} disabled={name.length < 2 || !sel.length} onClick={async () => { setBusy(true); try { const r = await api<{ key: string }>("/api/v1/admin/api-keys", { body: { name, scopes: sel } }); setCreated(r.key); router.refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Create key</Button>}>
        {created ? (
          <div className="space-y-3">
            <p className="text-sm text-warn">Copy this key now. It will not be shown again.</p>
            <div className="flex gap-2"><Input readOnly value={created} className="font-mono text-xs" /><Button variant="secondary" onClick={() => { navigator.clipboard.writeText(created).then(() => toast.success("Copied")); }} aria-label="Copy key"><Copy className="h-4 w-4" /></Button></div>
            <p className="text-xs text-muted">Send it as <code>Authorization: Bearer &lt;key&gt;</code>.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Accounting sync" /></Field>
            <fieldset><legend className="label mb-2">Scopes</legend><div className="flex flex-wrap gap-2">{scopes.map((s) => { const on = sel.includes(s.key); return <button key={s.key} type="button" aria-pressed={on} onClick={() => setSel(on ? sel.filter((x) => x !== s.key) : [...sel, s.key])} className={cn("focus-ring h-8 rounded-full border px-3 text-xs", on ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")}>{s.key}</button>; })}</div></fieldset>
          </div>
        )}
      </Sheet>
      <Confirm open={!!revoke} onClose={() => setRevoke(null)} danger title="Revoke this key?" body="Integrations using it will stop working immediately." confirmLabel="Revoke" onConfirm={async () => { try { await api(`/api/v1/admin/api-keys/${revoke}`, { method: "DELETE" }); toast.success("Key revoked"); setRevoke(null); router.refresh(); } catch (e) { toast.error(errorMessage(e)); } }} />
    </div>
  );
}
