"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Input, Select, Textarea, Toggle } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";

export function CustomerEditor({ id, initial }: { id: string; initial: { name: string; email: string; status: string; tags: string; notes: string; smsConsent: boolean } }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/v1/admin/customers/${id}`, { method: "PATCH", body: f });
      toast.success("Customer updated");
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3 p-5">
      <p className="font-semibold">Profile</p>
      <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Status" hint="Blocked customers cannot book online"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{["ACTIVE", "VIP", "BLOCKED"].map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <Field label="Tags" hint="Comma separated — used for coupon targeting"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="corporate, league" /></Field>
      <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="flex items-center justify-between"><span className="text-sm">Consented to promotional SMS</span><Toggle checked={f.smsConsent} onChange={(v) => setF({ ...f, smsConsent: v })} label="Promotional SMS consent" /></div>
      <Button loading={busy} onClick={save} className="w-full">Save</Button>
    </Card>
  );
}
