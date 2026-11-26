"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Field, Input, Select, Toggle, cn } from "@/components/ui";
import { Sheet, useToast } from "@/components/ui/client";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime } from "@/lib/time";

type Staff = { id: string; name: string; email: string | null; phone: string | null; roleKey: string; roleName: string; isActive: boolean; lastLoginAt: string | null };
type Role = { id: string; key: string; name: string; description: string | null; permissions: string[] };
type Perm = { key: string; group: string; label: string };

export function StaffManager({ staff, roles, meId, isSuper }: { staff: Staff[]; roles: Role[]; meId: string; isSuper: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<null | { id?: string; name: string; email: string; phone: string; roleKey: string; password: string; isActive: boolean }>(null);
  const [busy, setBusy] = useState(false);
  const assignable = roles.filter((r) => r.key !== "customer" && (isSuper || r.key !== "super_admin"));
  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      if (form.id) await api(`/api/v1/admin/staff/${form.id}`, { method: "PATCH", body: { name: form.name, roleKey: form.roleKey, isActive: form.isActive, password: form.password || undefined } });
      else await api("/api/v1/admin/staff", { body: { name: form.name, email: form.email, phone: form.phone || undefined, roleKey: form.roleKey, password: form.password } });
      toast.success("Staff saved");
      setForm(null);
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setForm({ name: "", email: "", phone: "", roleKey: "booking_staff", password: "", isActive: true })}><Plus className="h-4 w-4" /> Add staff</Button></div>
      <Card className="divide-y divide-line/60">
        {staff.map((s) => (
          <button key={s.id} disabled={s.roleKey === "super_admin" && !isSuper} onClick={() => setForm({ id: s.id, name: s.name, email: s.email ?? "", phone: s.phone ?? "", roleKey: s.roleKey, password: "", isActive: s.isActive })} className="flex w-full items-center justify-between gap-3 p-4 text-left text-sm hover:bg-white/[0.02] disabled:cursor-default">
            <div className="min-w-0"><p className="font-medium">{s.name}{s.id === meId && <span className="text-muted"> (you)</span>}</p><p className="truncate text-xs text-muted">{s.email ?? s.phone} · {s.lastLoginAt ? `last login ${formatDateTime(new Date(s.lastLoginAt))}` : "never signed in"}</p></div>
            <div className="flex gap-1.5"><Badge tone="neon">{s.roleName}</Badge>{!s.isActive && <Badge tone="red">inactive</Badge>}</div>
          </button>
        ))}
      </Card>
      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit staff" : "Add staff"} footer={<Button className="w-full" loading={busy} onClick={save}>Save</Button>}>
        {form && (
          <div className="grid gap-3">
            <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            {!form.id && <Field label="Email (sign-in)"><Input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>}
            {!form.id && <Field label="Phone (optional)"><Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>}
            <Field label="Role"><Select value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })} disabled={form.id === meId}>{assignable.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select></Field>
            <Field label={form.id ? "New password (optional)" : "Temporary password"} hint="8+ characters with letters and numbers. Changing it signs the user out everywhere."><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            {form.id && form.id !== meId && <div className="flex items-center justify-between"><span className="text-sm">Active</span><Toggle checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} label="Active" /></div>}
          </div>
        )}
      </Sheet>
    </div>
  );
}

export function RoleMatrixInner({ roles, perms, editableKeys }: { roles: Role[]; perms: Perm[]; editableKeys: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState(() => Object.fromEntries(roles.map((r) => [r.id, new Set(r.permissions)])));
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const staffRoles = roles.filter((r) => r.key !== "customer");
  const groups = [...new Set(perms.map((p) => p.group))];
  const toggle = (roleId: string, perm: string) => {
    setState((s) => {
      const n = new Set(s[roleId]);
      n.has(perm) ? n.delete(perm) : n.add(perm);
      return { ...s, [roleId]: n };
    });
    setDirty((d) => new Set(d).add(roleId));
  };
  const save = async () => {
    setBusy(true);
    try {
      for (const id of dirty) await api(`/api/v1/admin/roles/${id}`, { method: "PUT", body: { permissions: [...state[id]] } });
      toast.success("Permissions saved. Affected users get them on their next request.");
      setDirty(new Set());
      router.refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="mb-3 flex items-center justify-between"><p className="text-sm text-muted">Managers never receive credentials, role administration or settings unless you tick them here.</p><Button disabled={!dirty.size} loading={busy} onClick={save}>Save changes</Button></div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead className="sticky top-0 bg-surface"><tr className="border-b border-line/70"><th className="px-3 py-2 text-left font-medium text-muted">Permission</th>{staffRoles.map((r) => <th key={r.id} className="px-2 py-2 font-medium">{r.name}</th>)}</tr></thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                <tr><td colSpan={staffRoles.length + 1} className="bg-raised/40 px-3 py-1.5 text-[11px] font-semibold text-muted">{g}</td></tr>
                {perms.filter((p) => p.group === g).map((p) => (
                  <tr key={p.key} className="border-b border-line/30">
                    <td className="px-3 py-1.5">{p.label}<span className="block font-mono text-[10px] text-muted">{p.key}</span></td>
                    {staffRoles.map((r) => {
                      const on = r.key === "super_admin" || state[r.id].has(p.key);
                      const can = editableKeys.includes(r.key) && r.key !== "super_admin";
                      return <td key={r.id} className="px-2 py-1.5 text-center"><input type="checkbox" aria-label={`${r.name}: ${p.label}`} checked={on} disabled={!can} onChange={() => toggle(r.id, p.key)} className={cn("h-4 w-4 accent-[rgb(var(--neon))]", !can && "opacity-50")} /></td>;
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
