"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Megaphone } from "lucide-react";
import { Button, Card, Field, Textarea } from "@/components/ui";
import { Confirm, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";

export function MarkAllRead() {
  const router = useRouter();
  return <Button size="sm" variant="ghost" onClick={async () => { await api("/api/v1/admin/notifications/read", { method: "POST" }).catch(() => {}); router.refresh(); }}>Mark all read</Button>;
}

export function BroadcastForm({ consented }: { consented: number }) {
  const toast = useToast();
  const [msg, setMsg] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="max-w-xl space-y-3 p-5">
      <p className="flex items-center gap-2 font-semibold"><Megaphone className="h-4 w-4 text-neon" /> Promotional SMS</p>
      <p className="text-sm text-muted">Only the {consented} customer{consented === 1 ? "" : "s"} who opted in will receive it. Messages go through the queue, one per customer, and never twice for the same campaign.</p>
      <Field label={`Message (${msg.length}/300)`}><Textarea rows={4} maxLength={300} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Weekday mornings 20% off this week — code MORNING20" /></Field>
      <Button disabled={msg.trim().length < 10 || !consented} onClick={() => setConfirm(true)}>Send to {consented} customers</Button>
      <Confirm open={confirm} onClose={() => setConfirm(false)} loading={busy} title={`Send to ${consented} customers?`} body="This queues real SMS messages and cannot be undone." confirmLabel="Send" onConfirm={async () => { setBusy(true); try { const r = await api<{ queued: number }>("/api/v1/admin/notifications/broadcast", { body: { message: msg } }); toast.success(`${r.queued} messages queued`); setMsg(""); setConfirm(false); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }} />
    </Card>
  );
}
