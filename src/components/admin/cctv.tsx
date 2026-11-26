"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Plug, Plus, RefreshCw, Upload, XCircle } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Select, Toggle, cn } from "@/components/ui";
import { Confirm, Sheet, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime, formatRange } from "@/lib/time";

type Req = { id: string; status: string; mode: string; segment: string; startsAt: string; endsAt: string; createdAt: string; note: string | null; adminNote: string | null; rejectReason: string | null; booking: { id: string; code: string; resourceName: string }; customer: { name: string; phone: string }; files: number };
type Nvr = { id: string; name: string; host: string; port: number; protocol: string; username: string; status: string; model: string | null; firmware: string | null; lastCheckedAt: string | null; lastError: string | null; isActive: boolean; capabilities: { deviceInfo?: boolean; channelList?: boolean; recordSearch?: boolean; download?: boolean; notes?: string[]; timeMode?: string }; channels: { id: string; channelNo: number; name: string; isEnabled: boolean; turfs: { facilityId: string; isPrimary: boolean }[] }[]; logs: { id: string; level: string; message: string; createdAt: string }[] };

const TONE: Record<string, "orange" | "blue" | "green" | "red" | "gray"> = { REQUESTED: "orange", PENDING_REVIEW: "orange", APPROVED: "blue", SEARCHING: "blue", PROCESSING: "blue", READY: "green", FAILED: "red", REJECTED: "gray", EXPIRED: "gray" };

export function FootageQueue({ requests, canDownload }: { requests: Req[]; canDownload: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [reject, setReject] = useState<Req | null>(null);
  const [reason, setReason] = useState("");
  const act = async (id: string, action: string, extra: object = {}) => {
    setBusy(id + action);
    try {
      await api(`/api/v1/admin/cctv/footage/${id}`, { body: { action, ...extra } });
      toast.success(action === "approve" ? "Approved — export queued" : action === "reject" ? "Request rejected" : "Retry queued");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const upload = async (id: string, file: File | undefined) => {
    if (!file) return;
    setBusy(id + "upload");
    try {
      const fd = new FormData();
      fd.append("file", file);
      await api(`/api/v1/admin/cctv/footage/${id}`, { body: fd });
      toast.success("Clip uploaded — customer notified");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const download = async (id: string) => {
    try {
      const r = await api<{ url: string }>(`/api/v1/footage/${id}/link`, { body: {} });
      window.location.href = r.url;
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  if (!requests.length) return <EmptyState icon={<Camera className="h-5 w-5" />} title="No footage requests" body="Customers request match footage from their completed bookings." />;
  return (
    <div className="grid gap-3">
      {requests.map((r) => (
        <Card key={r.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{r.customer.name} · <Link href={`/admin/bookings/${r.booking.id}`} className="font-mono text-neon">{r.booking.code}</Link></p>
              <p className="text-xs text-muted">{r.booking.resourceName} · {r.segment.replace("_", " ").toLowerCase()} · {formatRange(new Date(r.startsAt), new Date(r.endsAt))} · requested {formatDateTime(new Date(r.createdAt))}</p>
              {r.note && <p className="mt-1 text-sm">“{r.note}”</p>}
              {r.adminNote && <p className="mt-2 whitespace-pre-line rounded-lg bg-raised/60 p-2 text-xs text-muted">{r.adminNote}</p>}
              {r.rejectReason && <p className="mt-1 text-xs text-muted">Rejected: {r.rejectReason}</p>}
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge tone={TONE[r.status] ?? "gray"}>{r.status.replace("_", " ").toLowerCase()}{r.mode === "ADMIN_ASSISTED" ? " · manual" : ""}</Badge>
              <div className="flex flex-wrap justify-end gap-2">
                {["REQUESTED", "PENDING_REVIEW"].includes(r.status) && (
                  <>
                    <Button size="sm" loading={busy === r.id + "approve"} onClick={() => act(r.id, "approve")}><CheckCircle2 className="h-4 w-4" /> Approve</Button>
                    <Button size="sm" variant="danger" onClick={() => { setReject(r); setReason(""); }}><XCircle className="h-4 w-4" /> Reject</Button>
                  </>
                )}
                {r.status === "FAILED" && <Button size="sm" variant="secondary" loading={busy === r.id + "retry"} onClick={() => act(r.id, "retry")}><RefreshCw className="h-4 w-4" /> Retry auto</Button>}
                {["FAILED", "APPROVED", "SEARCHING", "PROCESSING"].includes(r.status) && (
                  <label className={cn("focus-within:ring-2 focus-within:ring-neon/60 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold", busy === r.id + "upload" && "opacity-60")}>
                    <Upload className="h-4 w-4" /> {busy === r.id + "upload" ? "Uploading…" : "Upload clip"}
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" className="sr-only" onChange={(e) => upload(r.id, e.target.files?.[0])} />
                  </label>
                )}
                {r.status === "READY" && canDownload && <Button size="sm" variant="secondary" onClick={() => download(r.id)}>Download ({r.files})</Button>}
              </div>
            </div>
          </div>
        </Card>
      ))}
      <Sheet open={!!reject} onClose={() => setReject(null)} title="Reject footage request" footer={<Button variant="danger" className="w-full" loading={!!busy} onClick={async () => { if (reject) { await act(reject.id, "reject", { reason }); setReject(null); } }}>Reject request</Button>}>
        <Field label="Reason (sent to the customer)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Camera was offline during your match" /></Field>
      </Sheet>
    </div>
  );
}

export function NvrManager({ nvrs, turfs }: { nvrs: Nvr[]; turfs: { id: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<null | { id?: string; name: string; host: string; port: string; protocol: string; username: string; password: string; timeMode: string }>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState<Nvr | null>(null);

  const save = async () => {
    if (!form) return;
    setBusy("save");
    try {
      const body = { name: form.name, host: form.host.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), port: Number(form.port), protocol: form.protocol, username: form.username, password: form.password || undefined, timeMode: form.timeMode };
      if (form.id) await api(`/api/v1/admin/cctv/nvrs/${form.id}`, { method: "PATCH", body });
      else await api("/api/v1/admin/cctv/nvrs", { body });
      toast.success("NVR saved. Run Test connection to detect capabilities.");
      setForm(null);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const test = async (id: string) => {
    setBusy("test" + id);
    try {
      const r = await api<{ ok: boolean; error?: string; channels?: number }>(`/api/v1/admin/cctv/nvrs/${id}`, { method: "POST" });
      r.ok ? toast.success(`Connected · ${r.channels} channel(s) found`) : toast.error(r.error ?? "Connection failed");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const patchChannel = async (id: string, body: object) => {
    try {
      await api(`/api/v1/admin/cctv/channels/${id}`, { method: "PATCH", body });
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const mapTurf = async (facilityId: string, channelIds: string[], primaryId: string | null) => {
    try {
      await api("/api/v1/admin/cctv/mappings", { body: { facilityId, channelIds, primaryId } });
      toast.success("Camera mapping saved");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const allChannels = nvrs.flatMap((n) => n.channels.map((c) => ({ ...c, nvr: n.name })));

  return (
    <div className="space-y-5">
      <div className="flex justify-end"><Button onClick={() => setForm({ name: "", host: "", port: "80", protocol: "http", username: "admin", password: "", timeMode: "local" })}><Plus className="h-4 w-4" /> Add NVR</Button></div>
      {!nvrs.length && <EmptyState icon={<Plug className="h-5 w-5" />} title="No NVR connected" body="Add your Hikvision NVR's LAN or VPN address. Credentials are encrypted and never sent to the browser." />}
      {nvrs.map((n) => (
        <Card key={n.id} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-semibold">{n.name} <Badge tone={n.status === "ONLINE" ? "green" : n.status === "UNKNOWN" ? "gray" : "red"}>{n.status.replace("_", " ").toLowerCase()}</Badge></p>
              <p className="text-xs text-muted">{n.protocol}://{n.host}:{n.port} · user {n.username} · {n.model ?? "model unknown"}{n.firmware ? ` · fw ${n.firmware}` : ""}{n.lastCheckedAt ? ` · checked ${formatDateTime(new Date(n.lastCheckedAt))}` : ""}</p>
              {n.lastError && <p className="mt-1 text-xs text-bad">{n.lastError}</p>}
            </div>
            <div className="flex gap-2">
              <Button size="sm" loading={busy === "test" + n.id} onClick={() => test(n.id)}><RefreshCw className="h-4 w-4" /> Test connection</Button>
              <Button size="sm" variant="secondary" onClick={() => setForm({ id: n.id, name: n.name, host: n.host, port: String(n.port), protocol: n.protocol, username: n.username, password: "", timeMode: n.capabilities.timeMode ?? "local" })}>Edit</Button>
              <Button size="sm" variant="danger" onClick={() => setDel(n)}>Remove</Button>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([["deviceInfo", "Device info"], ["channelList", "Channel list"], ["recordSearch", "Recording search"], ["download", "Clip export"]] as const).map(([k, l]) => (
              <div key={k} className={cn("rounded-xl border px-3 py-2 text-xs", n.capabilities[k] ? "border-ok/30 text-ok" : "border-line text-muted")}>{n.capabilities[k] ? "✓" : "—"} {l}</div>
            ))}
          </div>
          {!!n.capabilities.notes?.length && <ul className="mt-2 list-disc pl-5 text-xs text-muted">{n.capabilities.notes.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          {!n.capabilities.download && n.status === "ONLINE" && <p className="mt-2 text-xs text-warn">Automatic export isn't available on this device; requests will fall back to the admin-assisted workflow (export manually, then upload the clip).</p>}
          {n.channels.length > 0 && (
            <div className="mt-4 divide-y divide-line/50 rounded-xl border border-line/60">
              {n.channels.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>CH{c.channelNo} · {c.name}</span>
                  <Toggle checked={c.isEnabled} onChange={(v) => patchChannel(c.id, { isEnabled: v })} label={`Enable channel ${c.channelNo}`} />
                </div>
              ))}
            </div>
          )}
          {n.logs.length > 0 && (
            <details className="mt-3 text-xs"><summary className="cursor-pointer text-muted">Connection log</summary><ul className="mt-2 space-y-1">{n.logs.map((l) => <li key={l.id} className={l.level === "ERROR" ? "text-bad" : "text-muted"}>{formatDateTime(new Date(l.createdAt))} · {l.message}</li>)}</ul></details>
          )}
        </Card>
      ))}

      {turfs.length > 0 && allChannels.length > 0 && (
        <Card className="p-5">
          <p className="mb-1 font-semibold">Camera ↔ turf mapping</p>
          <p className="mb-4 text-sm text-muted">Footage requests pull from the cameras mapped to the booked turf. The primary camera is used when the customer doesn't choose.</p>
          <div className="grid gap-4">
            {turfs.map((t) => {
              const mapped = allChannels.filter((c) => c.turfs.some((x) => x.facilityId === t.id));
              const primary = allChannels.find((c) => c.turfs.some((x) => x.facilityId === t.id && x.isPrimary))?.id ?? null;
              return (
                <div key={t.id}>
                  <p className="mb-2 text-sm font-medium">{t.name}</p>
                  <div className="flex flex-wrap gap-2">
                    {allChannels.map((c) => {
                      const on = mapped.some((m) => m.id === c.id);
                      return (
                        <button key={c.id} type="button" aria-pressed={on} onClick={() => { const ids = on ? mapped.filter((m) => m.id !== c.id).map((m) => m.id) : [...mapped.map((m) => m.id), c.id]; mapTurf(t.id, ids, ids.includes(primary ?? "") ? primary : ids[0] ?? null); }} className={cn("focus-ring h-9 rounded-full border px-3 text-xs", on ? "border-neon bg-neon/10 text-neon" : "border-line text-muted")}>
                          {c.nvr} · CH{c.channelNo} {c.name}{primary === c.id ? " ★" : ""}
                        </button>
                      );
                    })}
                  </div>
                  {mapped.length > 1 && (
                    <Select className="mt-2 max-w-xs" value={primary ?? ""} onChange={(e) => mapTurf(t.id, mapped.map((m) => m.id), e.target.value)} aria-label={`Primary camera for ${t.name}`}>
                      {mapped.map((m) => <option key={m.id} value={m.id}>Primary: CH{m.channelNo} {m.name}</option>)}
                    </Select>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit NVR" : "Add NVR"} footer={<Button className="w-full" loading={busy === "save"} onClick={save}>Save</Button>}>
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Main NVR" /></Field>
            <Field label="Host / IP"><Input value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="192.168.1.64" /></Field>
            <Field label="Port"><Input type="number" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} /></Field>
            <Field label="Protocol"><Select value={form.protocol} onChange={(e) => setForm({ ...form, protocol: e.target.value })}><option value="http">HTTP</option><option value="https">HTTPS</option></Select></Field>
            <Field label="Time mode" hint="Most NVRs expect local time in search requests"><Select value={form.timeMode} onChange={(e) => setForm({ ...form, timeMode: e.target.value })}><option value="local">Device local time (Asia/Dhaka)</option><option value="utc">UTC</option></Select></Field>
            <Field label="Username"><Input autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
            <Field label={form.id ? "Password (leave blank to keep)" : "Password"}><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <p className="text-xs text-muted sm:col-span-2">Use a dedicated low-privilege NVR user with playback/export rights only. The password is encrypted with AES-256-GCM on the server.</p>
          </div>
        )}
      </Sheet>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={`Remove ${del?.name}?`} body="Its channels and turf mappings are removed too. Past footage files are kept until retention expires." confirmLabel="Remove" onConfirm={async () => { if (!del) return; try { await api(`/api/v1/admin/cctv/nvrs/${del.id}`, { method: "DELETE" }); toast.success("NVR removed"); setDel(null); router.refresh(); } catch (e) { toast.error(errorMessage(e)); } }} />
    </div>
  );
}
